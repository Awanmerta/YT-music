export async function downloadProjectZip(): Promise<void> {
  const res = await fetch('/api/download-project', {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'yt-music-windows11.zip';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function downloadPortableExe(): Promise<void> {
  const res = await fetch('/api/download-portable-exe', {
    method: 'GET',
    credentials: 'same-origin',
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || contentType.includes('application/json') || contentType.includes('text/html')) {
    let message = `HTTP ${res.status}`;
    if (contentType.includes('application/json')) {
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) message = data.error;
      } catch {
        // ignore parse error
      }
    } else if (contentType.includes('text/html')) {
      message = 'Portable .exe download requires the live app server. Run the .zip or build via GitHub Actions.';
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'YT-Music-Windows11-Portable.exe';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

