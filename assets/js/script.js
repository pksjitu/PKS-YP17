/* PKS JITU — automatic media archive */
const CONFIG = {
  GITHUB_OWNER: 'pksjitu',
  GITHUB_REPO: 'PKS-YP17',
  GITHUB_BRANCH: 'main',
  LOGO_PKS_URL: 'https://files.catbox.moe/dagf7f.png',
  LOGO_JITU_URL: 'https://files.catbox.moe/4kpdq9.png',
  PHOTOS_FOLDER: 'media/photos',
  VIDEOS_FOLDER: 'media/videos',
  REFRESH_INTERVAL: 300000
};

const gallery = document.getElementById('gallery');
const viewer = document.getElementById('viewer');
const viewerContent = document.getElementById('viewer-content');
const viewerCaption = document.getElementById('viewer-caption');
const statusLabel = document.getElementById('update-status');
const resultCount = document.getElementById('result-count');
const PHOTO_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'ogv']);
const EXCLUDED_LOGOS = new Set(['pks.jpg', 'jitu.jpg']);
let media = [];
let activeFilter = 'all';
let hasLoaded = false;
let isLoading = false;
let lastVersion = '';

function encodePath(value) {
  return value.split('/').map(encodeURIComponent).join('/');
}
function extensionOf(value) {
  const name = value.split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
function rawFileUrl(path, sha) {
  const base = 'https://raw.githubusercontent.com/' + encodeURIComponent(CONFIG.GITHUB_OWNER) + '/' + encodeURIComponent(CONFIG.GITHUB_REPO) + '/' + encodeURIComponent(CONFIG.GITHUB_BRANCH) + '/' + encodePath(path);
  return sha ? base + '?v=' + encodeURIComponent(sha) : base;
}
function collectMedia(tree) {
  const photoPrefix = CONFIG.PHOTOS_FOLDER.replace(/^\/+|\/+$/g, '') + '/';
  const videoPrefix = CONFIG.VIDEOS_FOLDER.replace(/^\/+|\/+$/g, '') + '/';
  const found = [];
  for (const file of tree) {
    if (file.type !== 'blob') continue;
    const path = file.path || '';
    const isPhoto = path.startsWith(photoPrefix);
    const isVideo = path.startsWith(videoPrefix);
    if (!isPhoto && !isVideo) continue;
    const extension = extensionOf(path);
    if (isPhoto && (!PHOTO_EXTENSIONS.has(extension) || EXCLUDED_LOGOS.has(path.split('/').pop().toLowerCase()))) continue;
    if (isVideo && !VIDEO_EXTENSIONS.has(extension)) continue;
    const filename = path.split('/').pop();
    found.push({
      id: path, path, title: /^(?:foto|video|vidio)\s*\d+$/i.test(filename.replace(/\.[^.]+$/, '')) ? '' : filename.replace(/\.[^.]+$/, ''),
      type: isPhoto ? 'photo' : 'video', extension,
      url: rawFileUrl(path, file.sha), sha: file.sha || ''
    });
  }
  return found.sort((a, b) => naturalCompare(a.path, b.path));
}
async function loadGithubMedia() {
  // Utamakan API hosting (Vercel) karena API membaca folder media langsung.
  // Jika API tidak tersedia atau hasilnya kosong, gunakan indeks statis GitHub.
  try {
    const apiResponse = await fetch('/api/media?v=' + Date.now(), { cache: 'no-store' });
    if (apiResponse.ok) {
      const apiData = await apiResponse.json();
      if (apiData && Array.isArray(apiData.media) && apiData.media.length > 0) {
        const apiMedia = apiData.media.filter(item => {
          const path = typeof item.path === 'string' ? item.path : '';
          const extension = extensionOf(path);
          const isPhoto = path.startsWith(CONFIG.PHOTOS_FOLDER + '/');
          const isVideo = path.startsWith(CONFIG.VIDEOS_FOLDER + '/');
          if (isPhoto) return PHOTO_EXTENSIONS.has(extension) && !EXCLUDED_LOGOS.has(path.split('/').pop().toLowerCase());
          if (isVideo) return VIDEO_EXTENSIONS.has(extension);
          return false;
        }).map(item => ({
          ...item,
          title: item.title || '',
          type: item.type === 'video' ? 'video' : 'photo',
          url: item.url || rawFileUrl(item.path)
        }));
        if (apiMedia.length > 0) {
          apiMedia.sort((a, b) => naturalCompare(a.path, b.path));
          return { media: apiMedia, version: apiData.version || JSON.stringify(apiMedia.map(item => [item.path, item.sha])) };
        }
      }
    }
  } catch (error) {
    console.warn('API media tidak tersedia, memakai indeks GitHub:', error);
  }

  const endpoint = 'https://raw.githubusercontent.com/' +
    encodeURIComponent(CONFIG.GITHUB_OWNER) + '/' +
    encodeURIComponent(CONFIG.GITHUB_REPO) + '/' +
    encodeURIComponent(CONFIG.GITHUB_BRANCH) +
    '/media-index.json?v=' + Date.now();
  const response = await fetch(endpoint, { cache: 'no-store' });
  if (!response.ok) throw new Error('Indeks media gagal dimuat (' + response.status + ').');
  const data = await response.json();
  if (!data || !Array.isArray(data.files)) throw new Error('Format indeks media tidak valid.');

  const found = [];
  for (const entry of data.files) {
    const path = typeof entry.path === 'string' ? entry.path : '';
    if (!path) continue;
    const extension = extensionOf(path);
    const isPhoto = path.startsWith(CONFIG.PHOTOS_FOLDER + '/');
    const isVideo = path.startsWith(CONFIG.VIDEOS_FOLDER + '/');
    if (isPhoto && (!PHOTO_EXTENSIONS.has(extension) || EXCLUDED_LOGOS.has(path.split('/').pop().toLowerCase()))) continue;
    if (isVideo && !VIDEO_EXTENSIONS.has(extension)) continue;
    if (!isPhoto && !isVideo) continue;

    const filename = path.split('/').pop();
    const title = filename.replace(/\\.[^.]+$/, '');
    found.push({
      id: path,
      path,
      title: /^(?:foto|video|vidio)\\s*\\d+$/i.test(title) ? '' : title,
      type: isVideo ? 'video' : 'photo',
      extension,
      url: rawFileUrl(path),
      sha: ''
    });
  }

  found.sort((a, b) => naturalCompare(a.path, b.path));
  return { media: found, version: JSON.stringify(data.files) };
}
function setLogo(id, externalUrl, localFilename, source) {
  const image = document.getElementById(id);
  if (!image) return;
  const localPath = CONFIG.PHOTOS_FOLDER + '/' + localFilename;
  const candidates = [];
  if (externalUrl) candidates.push(externalUrl);
  if (source === 'vercel') candidates.push('/' + encodePath(localPath));
  else candidates.push(rawFileUrl(localPath));
  let index = 0;
  image.hidden = true;
  image.onerror = () => {
    index += 1;
    if (index < candidates.length) image.src = candidates[index];
    else { image.hidden = true; image.removeAttribute('src'); }
  };
  image.onload = () => { image.hidden = false; };
  if (candidates.length) image.src = candidates[0];
}
function setupLogos(source) {
  setLogo('logo-pks', CONFIG.LOGO_PKS_URL, 'pks.jpg', source);
  setLogo('logo-jitu', CONFIG.LOGO_JITU_URL, 'jitu.jpg', source);
}
async function loadMedia() {
  if (isLoading) return;
  isLoading = true;
  statusLabel.textContent = 'MEMPERBARUI...';
  try {
    const data = await loadGithubMedia();
    const source = 'github';
    const version = data.version || JSON.stringify(data.media.map(item => [item.path, item.sha]));
    if (version !== lastVersion || !hasLoaded) {
      media = data.media.map(item => ({
        ...item,
        title: item.title ?? '',
        type: item.type === 'video' ? 'video' : 'photo'
      })).sort((a, b) => naturalCompare(a.path, b.path));
      lastVersion = version;
      updateStats();
      render();
      setupLogos(source);
    }
    hasLoaded = true;
    statusLabel.textContent = 'ARSIP DIPERBARUI OTOMATIS';
  } catch (error) {
    console.error(error);
    statusLabel.textContent = 'GAGAL MEMUAT';
    if (!hasLoaded) {
      gallery.replaceChildren();
      const message = document.createElement('div');
      message.className = 'empty-state';
      message.textContent = error.message;
      gallery.appendChild(message);
      resultCount.textContent = 'Arsip tidak dapat dimuat';
    }
  } finally { isLoading = false; }
}
function updateStats() {
  document.getElementById('total-count').textContent = media.length;
  document.getElementById('photo-count').textContent = media.filter(item => item.type === 'photo').length;
  document.getElementById('video-count').textContent = media.filter(item => item.type === 'video').length;
}
function getFilteredMedia() {
  return media.filter(item => {
    const matchesType = activeFilter === 'all' || item.type === activeFilter;
    return matchesType;
  });
}
function render() {
  const filtered = getFilteredMedia();
  gallery.replaceChildren();
  resultCount.innerHTML = '<strong>' + filtered.length + '</strong> dari ' + media.length + ' media';
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Belum ada media di kategori ini.';
    gallery.appendChild(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  filtered.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'media-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', item.title ? 'Buka ' + item.title : 'Buka media');
    const visual = document.createElement('div');
    visual.className = 'media-visual';
    const preview = document.createElement(item.type === 'video' ? 'video' : 'img');
    preview.src = item.url;
    if (item.type === 'video') {
      preview.muted = true; preview.autoplay = true; preview.loop = true; preview.preload = 'auto'; preview.playsInline = true; preview.setAttribute('autoplay', ''); preview.setAttribute('loop', ''); preview.setAttribute('muted', '');
    } else {
      preview.alt = item.title || 'Foto arsip'; preview.loading = 'lazy'; preview.decoding = 'async';
    }
    preview.onerror = () => { card.classList.add('media-unavailable'); };
    visual.appendChild(preview);
    if (item.type === 'video') {
      const play = document.createElement('span');
      play.className = 'media-play'; play.textContent = '▶'; visual.appendChild(play);
    }
    const overlay = document.createElement('div');
    overlay.className = 'media-overlay';
    const top = document.createElement('div');
    top.className = 'media-topline';
    const kind = document.createElement('span');
    kind.className = 'media-kind'; kind.textContent = item.type === 'video' ? 'VIDEO' : 'PHOTOGRAPH';
    top.append(kind);
    overlay.append(top);
    if (item.title) {
      const title = document.createElement('div');
      title.className = 'media-title';
      title.textContent = item.title;
      overlay.append(title);
    }
    visual.appendChild(overlay);
    card.appendChild(visual);
    const open = () => openViewer(item);
    card.addEventListener('click', open);
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
    });
    fragment.appendChild(card);
  });
  gallery.appendChild(fragment);
}
function openViewer(item) {
  viewerContent.replaceChildren();
  const element = document.createElement(item.type === 'video' ? 'video' : 'img');
  element.src = item.url;
  if (item.type === 'video') { element.controls = true; element.autoplay = true; element.playsInline = true; }
  else element.alt = item.title || 'Foto arsip';
  viewerContent.appendChild(element);
  viewerCaption.textContent = item.title || '';
  viewer.classList.add('open');
  viewer.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  document.getElementById('close-viewer').focus();
}
function closeViewer() {
  viewer.classList.remove('open');
  viewer.setAttribute('aria-hidden', 'true');
  const video = viewerContent.querySelector('video');
  if (video) video.pause();
  viewerContent.replaceChildren();
  viewerCaption.textContent = '';
  document.body.style.overflow = '';
}
document.querySelectorAll('.filter-btn').forEach(button => {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    document.querySelectorAll('.filter-btn').forEach(item => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    render();
  });
});
document.getElementById('close-viewer').addEventListener('click', closeViewer);
viewer.addEventListener('click', event => { if (event.target === viewer) closeViewer(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && viewer.classList.contains('open')) closeViewer();
});
loadMedia();
setInterval(loadMedia, CONFIG.REFRESH_INTERVAL);
