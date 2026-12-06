import { iconImage, pointsIcon, tiers, tierIcon } from './tiers.js';

const number = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });

// The skin sheet: upgrade levels and color variants with Riot's preview videos.
// Any element with data-view-skin opens it.
export function createSkinViewer({ load }) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId('skin-viewer');
  const video = byId('viewer-video');
  const image = byId('viewer-image');
  const empty = byId('viewer-empty');
  const caption = byId('viewer-caption');
  const sound = byId('viewer-sound');
  const levelList = byId('viewer-levels');
  const chromaList = byId('viewer-chromas');
  const requests = new Map();
  let skin;
  let ticket = 0;

  function details(id) {
    if (!requests.has(id)) {
      requests.set(id, load(`/api/skins/${id}`).catch((error) => {
        requests.delete(id);
        throw error;
      }));
    }
    return requests.get(id);
  }

// Plays with sound. Browsers may refuse sound without a recent tap (the first
  // video, which loads after the tap); then it plays muted until a tap on it.
  function play() {
    video.muted = false;
    sound.hidden = true;
    video.play().catch(() => {
      video.muted = true;
      sound.hidden = false;
      return video.play();
    }).catch(() => { /* Nothing more to do: the still frame stays. */ });
  }

  function stopVideo() {
    sound.hidden = true;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function show({ video: source, image: picture }, text) {
    caption.textContent = text;
    empty.hidden = true;
    if (source) {
      image.hidden = true;
      video.hidden = false;
      video.src = source;
      play();
      return;
    }
    stopVideo();
    video.hidden = true;
    const still = picture ?? skin.image;
    image.hidden = !still;
    if (still) image.src = still;
    empty.hidden = Boolean(still);
    empty.textContent = 'Riot no tiene vídeo ni imagen de esta opción.';
  }

  function press(list, button) {
    for (const option of [...levelList.children, ...chromaList.children]) option.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
  }

  function option(list, label, note, onSelect, swatch) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'viewer-option';
    button.setAttribute('aria-pressed', 'false');
    if (swatch) button.append(iconImage(swatch, 'viewer-swatch'));
    const text = document.createElement('span');
    text.className = 'viewer-option-text';
    text.textContent = label;
    if (note) {
      const small = document.createElement('small');
      small.textContent = note;
      text.append(small);
    }
    button.append(text);
    button.addEventListener('click', () => {
      press(list, button);
      onSelect();
    });
    list.append(button);
    return button;
  }

  function render(data) {
    skin = data;
    byId('viewer-name').textContent = data.name;
    const edition = byId('viewer-edition');
    edition.replaceChildren();
    const icon = tierIcon(data.tier);
    if (icon) edition.append(iconImage(icon, 'viewer-tier'));
    edition.append(data.tier?.name ?? 'Sin edición');
    dialog.style.setProperty('--tier', tiers[data.tier?.rank]?.color ?? '#7b8499');
    const price = byId('viewer-price');
    price.replaceChildren();
    if (data.price === null) price.append('No se vende');
    else price.append(iconImage(pointsIcon, 'points-icon', 'PV'), number.format(data.price));

    levelList.replaceChildren();
    chromaList.replaceChildren();
    const last = data.levels.length;
    const levelButtons = data.levels.map((level) => option(levelList, `Nivel ${level.level}`, level.item,
      () => show(level, level.video ? `Nivel ${level.level}: ${level.item.toLowerCase()}` : `Nivel ${level.level}: sin vídeo de Riot`)));
    const chromaButtons = data.chromas.length > 1 ? data.chromas.map((chroma, index) => option(chromaList, chroma.name, null,
      () => show(index === 0 ? { ...data.levels[0], video: data.levels[last - 1]?.video ?? data.levels[0]?.video } : chroma,
        index === 0 ? 'Variante original' : `Variante ${chroma.name.toLowerCase()}${last > 1 ? ` · se desbloquea en el nivel ${last}` : ''}`),
      chroma.swatch)) : [];
    byId('viewer-levels-group').hidden = data.levels.length < 2;
    byId('viewer-chromas-group').hidden = chromaButtons.length === 0;

    // Start on the most upgraded level Riot filmed, as the store preview does.
    const start = levelButtons.findLast((_, index) => data.levels[index].video) ?? levelButtons[0];
    if (start) start.click();
    else show({ video: null, image: data.image }, '');
  }

  async function open(id, opener) {
    const current = ++ticket;
    dialog.dataset.loading = 'true';
    byId('viewer-name').textContent = 'Cargando…';
    byId('viewer-edition').replaceChildren();
    byId('viewer-price').replaceChildren();
    levelList.replaceChildren();
    chromaList.replaceChildren();
    caption.textContent = '';
    stopVideo();
    video.hidden = true;
    image.hidden = true;
    empty.hidden = true;
    dialog.returnFocus = opener;
    if (!dialog.open) dialog.showModal();
    // Still inside the tap: lets some browsers allow sound on the video that loads next.
    video.muted = false;
    void video.play().catch(() => {});
    try {
      const data = await details(id);
      if (current !== ticket || !dialog.open) return;
      render(data);
    } catch (error) {
      if (current !== ticket) return;
      byId('viewer-name').textContent = 'Skin';
      empty.hidden = false;
      empty.textContent = error.message;
    } finally {
      if (current === ticket) delete dialog.dataset.loading;
    }
  }

  document.addEventListener('click', (event) => {
    const opener = event.target.closest?.('[data-view-skin]');
    if (opener) void open(opener.dataset.viewSkin, opener);
  });
  byId('viewer-close').addEventListener('click', () => dialog.close());
  // Without controls a tap on the video only turns the sound on; it never pauses.
  const unmute = () => {
    if (!video.muted) return;
    video.muted = false;
    sound.hidden = true;
    void video.play().catch(() => {});
  };
  sound.addEventListener('click', unmute);
  video.addEventListener('click', unmute);
  // Keeps playing if the system pauses it (e.g. after a phone call ends).
  video.addEventListener('pause', () => {
    if (dialog.open && !video.hidden && video.src && !document.hidden) void video.play().catch(() => {});
  });
  // A tap on the backdrop (the dialog box itself, outside its panel) closes it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    ticket += 1;
    stopVideo();
    dialog.returnFocus?.focus?.({ preventScroll: true });
  });
}
