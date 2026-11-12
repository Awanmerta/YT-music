import { EqBand, Track } from '../types/music';

interface PlaybackDeck {
  audioEl: HTMLAudioElement | null;
  mediaSource: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  schedulerId: number | null;
  stepIndex: number;
  track: Track | null;
  isPlaying: boolean;
  fadeCleanupId: number | null;
}

function createEmptyDeck(): PlaybackDeck {
  return {
    audioEl: null,
    mediaSource: null,
    gainNode: null,
    schedulerId: null,
    stepIndex: 0,
    track: null,
    isPlaying: false,
    fadeCleanupId: null,
  };
}

class MusicAudioEngine {
  private ctx: AudioContext | null = null;
  private filters: BiquadFilterNode[] = [];
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private eqInput: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private decks: [PlaybackDeck, PlaybackDeck] = [createEmptyDeck(), createEmptyDeck()];
  private activeDeckIndex: 0 | 1 = 0;

  private volume = 0.78;
  private muted = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.eqInput = this.ctx.createGain();
      this.eqInput.gain.value = 1;

      const bandConfigs: Array<{ freq: number; type: BiquadFilterType; q: number }> = [
        { freq: 80, type: 'lowshelf', q: 1.0 },
        { freq: 250, type: 'peaking', q: 1.4 },
        { freq: 1000, type: 'peaking', q: 1.4 },
        { freq: 4000, type: 'peaking', q: 1.4 },
        { freq: 12000, type: 'highshelf', q: 1.0 },
      ];

      this.filters = bandConfigs.map((cfg) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.type = cfg.type;
        filter.frequency.value = cfg.freq;
        filter.Q.value = cfg.q;
        filter.gain.value = 0;
        return filter;
      });

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      // Wire chain: eqInput -> filters[0..4] -> masterGain -> analyser -> destination
      let prevNode: AudioNode = this.eqInput;
      for (const filter of this.filters) {
        prevNode.connect(filter);
        prevNode = filter;
      }
      prevNode.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Prepare filtered noise buffer for brushed percussion
      const bufferSize = this.ctx.sampleRate * 0.2;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private ensureDeckGain(deck: PlaybackDeck): GainNode {
    const ctx = this.ensureContext();
    if (!deck.gainNode) {
      deck.gainNode = ctx.createGain();
      deck.gainNode.gain.value = 1;
      deck.gainNode.connect(this.eqInput!);
    }
    return deck.gainNode;
  }

  private stopDeck(deck: PlaybackDeck) {
    deck.isPlaying = false;
    if (deck.fadeCleanupId !== null) {
      clearTimeout(deck.fadeCleanupId);
      deck.fadeCleanupId = null;
    }
    if (deck.schedulerId !== null) {
      clearInterval(deck.schedulerId);
      deck.schedulerId = null;
    }
    if (deck.audioEl) {
      deck.audioEl.pause();
      deck.audioEl.ontimeupdate = null;
      deck.audioEl.onended = null;
    }
  }

  private fadeOutDeck(deck: PlaybackDeck, durationSec: number) {
    if (!deck.isPlaying || !this.ctx || !deck.gainNode) {
      this.stopDeck(deck);
      return;
    }
    if (deck.fadeCleanupId !== null) {
      clearTimeout(deck.fadeCleanupId);
      deck.fadeCleanupId = null;
    }
    // Detach callbacks immediately so outgoing deck cannot hijack UI time or trigger double skip
    if (deck.audioEl) {
      deck.audioEl.ontimeupdate = null;
      deck.audioEl.onended = null;
    }
    const now = this.ctx.currentTime;
    const gainParam = deck.gainNode.gain;
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(Math.max(0.0001, gainParam.value), now);
    gainParam.linearRampToValueAtTime(0.0001, now + durationSec);

    deck.fadeCleanupId = window.setTimeout(() => {
      this.stopDeck(deck);
      if (deck.gainNode && this.ctx) {
        deck.gainNode.gain.setValueAtTime(1, this.ctx.currentTime);
      }
    }, Math.round(durationSec * 1000) + 60);
  }

  public setEqualizer(bands: EqBand[]) {
    if (!this.ctx || this.filters.length === 0) return;
    bands.forEach((band, i) => {
      if (this.filters[i]) {
        this.filters[i].gain.setTargetAtTime(band.gain, this.ctx!.currentTime, 0.03);
      }
    });
  }

  public setVolume(vol: number, muted: boolean) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public fadeOut(durationSec: number) {
    if (durationSec <= 0) {
      this.stop();
      return;
    }
    const active = this.decks[this.activeDeckIndex];
    const other = this.decks[this.activeDeckIndex === 0 ? 1 : 0];
    this.stopDeck(other);
    this.fadeOutDeck(active, durationSec);
  }

  public startTrack(
    track: Track,
    startTime = 0,
    onLocalTimeUpdate?: (time: number, dur: number) => void,
    onEnded?: () => void,
    crossfadeSec = 0
  ) {
    if (track.source === 'youtube') {
      if (crossfadeSec > 0) {
        this.fadeOut(crossfadeSec);
      } else {
        this.stop();
      }
      return;
    }

    const ctx = this.ensureContext();
    const prevDeck = this.decks[this.activeDeckIndex];
    const canCrossfade = crossfadeSec > 0 && prevDeck.isPlaying && prevDeck.track !== null;

    if (canCrossfade) {
      this.activeDeckIndex = this.activeDeckIndex === 0 ? 1 : 0;
      const incomingDeck = this.decks[this.activeDeckIndex];
      this.stopDeck(incomingDeck);
      this.fadeOutDeck(prevDeck, crossfadeSec);
    } else {
      this.stop();
    }

    const deck = this.decks[this.activeDeckIndex];
    const deckGain = this.ensureDeckGain(deck);
    const now = ctx.currentTime;
    deckGain.gain.cancelScheduledValues(now);

    if (canCrossfade) {
      deckGain.gain.setValueAtTime(0.0001, now);
      deckGain.gain.linearRampToValueAtTime(1, now + crossfadeSec);
    } else {
      deckGain.gain.setValueAtTime(1, now);
    }

    deck.track = track;
    deck.isPlaying = true;

    if (track.source === 'local' && track.audioUrl) {
      if (!deck.audioEl) {
        deck.audioEl = new Audio();
        deck.audioEl.crossOrigin = 'anonymous';
        deck.mediaSource = ctx.createMediaElementSource(deck.audioEl);
        deck.mediaSource.connect(deckGain);
      }
      deck.audioEl.src = track.audioUrl;
      deck.audioEl.currentTime = startTime;
      deck.audioEl.volume = 1; // Master volume is controlled via Web Audio masterGain
      deck.audioEl.ontimeupdate = () => {
        if (deck.audioEl && onLocalTimeUpdate) {
          onLocalTimeUpdate(deck.audioEl.currentTime, deck.audioEl.duration || track.duration);
        }
      };
      deck.audioEl.onended = () => {
        if (onEnded) onEnded();
      };
      void deck.audioEl.play().catch(() => {
        // Fallback silently if browser blocks autoplay before gesture
      });
      return;
    }

    // Built-in synthesized musical arrangement
    deck.stepIndex = Math.floor(startTime * 2) % 16;
    const stepMs = (60 / track.synth.bpm / 2) * 1000;

    this.triggerSynthStep(deck, track);
    deck.schedulerId = window.setInterval(() => {
      if (!deck.isPlaying || !deck.track) return;
      this.triggerSynthStep(deck, deck.track);
    }, stepMs);
  }

  public pause() {
    const otherIdx: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    this.stopDeck(this.decks[otherIdx]);

    const deck = this.decks[this.activeDeckIndex];
    deck.isPlaying = false;
    if (deck.schedulerId !== null) {
      clearInterval(deck.schedulerId);
      deck.schedulerId = null;
    }
    if (deck.audioEl && !deck.audioEl.paused) {
      deck.audioEl.pause();
    }
  }

  public resume(
    track: Track,
    currentTime: number,
    onLocalTimeUpdate?: (time: number, dur: number) => void,
    onEnded?: () => void
  ) {
    const deck = this.decks[this.activeDeckIndex];
    if (track.source === 'local' && deck.audioEl && deck.track?.id === track.id) {
      const ctx = this.ensureContext();
      const gain = this.ensureDeckGain(deck);
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(1, ctx.currentTime);
      deck.isPlaying = true;
      void deck.audioEl.play().catch(() => {});
      return;
    }
    this.startTrack(track, currentTime, onLocalTimeUpdate, onEnded, 0);
  }

  public seek(track: Track, time: number) {
    const deck = this.decks[this.activeDeckIndex];
    if (track.source === 'local' && deck.audioEl) {
      deck.audioEl.currentTime = time;
    }
    deck.stepIndex = Math.floor(time * 2) % 16;
  }

  public stop() {
    this.stopDeck(this.decks[0]);
    this.stopDeck(this.decks[1]);
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.decks[0].gainNode) this.decks[0].gainNode.gain.setValueAtTime(1, now);
      if (this.decks[1].gainNode) this.decks[1].gainNode.gain.setValueAtTime(1, now);
    }
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    const activePlaying = this.decks[0].isPlaying || this.decks[1].isPlaying;
    if (!this.analyser || !activePlaying) {
      target.fill(0);
      return false;
    }
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  private midiOffsetToHz(rootHz: number, semitones: number): number {
    return rootHz * Math.pow(2, semitones / 12);
  }

  private triggerSynthStep(deck: PlaybackDeck, track: Track) {
    if (!this.ctx) return;
    const deckGain = this.ensureDeckGain(deck);
    const now = this.ctx.currentTime;
    const step = deck.stepIndex % 16;
    const bar = Math.floor(step / 4) % track.synth.chords.length;
    const beatStep = step % 4;
    const stepDur = 60 / track.synth.bpm / 2;

    if (beatStep === 0) {
      const chord = track.synth.chords[bar];
      const chordDur = stepDur * 3.8;
      chord.forEach((semi, idx) => {
        const freq = this.midiOffsetToHz(track.synth.rootHz, semi);
        this.playTone(
          deckGain,
          freq,
          now + idx * 0.02,
          chordDur,
          track.synth.style === 'synthwave' ? 'sawtooth' : 'triangle',
          track.synth.style === 'ambient' ? 0.055 : 0.045,
          track.synth.style === 'lofi' ? 950 : 1400
        );
      });
    }

    if (beatStep === 0 || (beatStep === 2 && track.synth.style !== 'ambient')) {
      const bassSemi = track.synth.bassPattern[bar % track.synth.bassPattern.length];
      const bassFreq = this.midiOffsetToHz(track.synth.rootHz / 2, bassSemi);
      this.playTone(deckGain, bassFreq, now, stepDur * 1.6, 'sine', 0.13, 380);
    }

    if (track.synth.style === 'synthwave' || track.synth.style === 'house' || step % 2 === 1) {
      const chord = track.synth.chords[bar];
      const noteSemi = chord[step % chord.length] + 12;
      const arpFreq = this.midiOffsetToHz(track.synth.rootHz, noteSemi);
      this.playTone(
        deckGain,
        arpFreq,
        now,
        stepDur * 0.85,
        track.synth.style === 'acoustic' ? 'triangle' : 'sine',
        track.synth.style === 'ambient' ? 0.025 : 0.038,
        1800
      );
    }

    if (track.synth.style !== 'ambient') {
      if (beatStep === 0 || (track.synth.style === 'house' && beatStep === 2)) {
        this.playKick(deckGain, now, track.synth.style === 'house' ? 0.22 : 0.14);
      }
      if (step % 2 === 1) {
        this.playHat(deckGain, now, track.synth.style === 'lofi' ? 0.025 : 0.038);
      }
    }

    deck.stepIndex = (deck.stepIndex + 1) % 16;
  }

  private playTone(
    output: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    cutoffHz: number
  ) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.value = 0.7;

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(output);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private playKick(output: AudioNode, startTime: number, peakGain: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.11);

    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);

    osc.connect(gain);
    gain.connect(output);
    osc.start(startTime);
    osc.stop(startTime + 0.2);
  }

  private playHat(output: AudioNode, startTime: number, peakGain: number) {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6500, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    src.start(startTime);
    src.stop(startTime + 0.055);
  }
}

export const audioEngine = new MusicAudioEngine();
