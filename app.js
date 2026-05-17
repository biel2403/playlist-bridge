const SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize";
const SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_API_URL = "https://api.spotify.com/v1";
const SPOTIFY_SCOPES = ["playlist-modify-public", "playlist-modify-private", "user-read-private"];
const CONFIGURED_SPOTIFY_CLIENT_ID = window.PLAYLIST_BRIDGE_CONFIG?.spotifyClientId?.trim() || "";
const PRODUCTION_REDIRECT_URI = window.PLAYLIST_BRIDGE_CONFIG?.productionRedirectUri?.trim() || "";
const LOCAL_REDIRECT_URI = "http://127.0.0.1:8765/index.html";

const storageKeys = {
  spotifyClientId: "playlistBridge.spotifyClientId",
  spotifyCodeVerifier: "playlistBridge.spotifyCodeVerifier",
  spotifyState: "playlistBridge.spotifyState",
  spotifyToken: "playlistBridge.spotifyToken",
  pendingInput: "playlistBridge.pendingInput",
  pendingName: "playlistBridge.pendingName",
};

const platforms = {
  Spotify: (query) => `https://open.spotify.com/search/${encodeURIComponent(query)}`,
  "YouTube Music": (query) => `https://music.youtube.com/search?q=${encodeURIComponent(query)}`,
  "Apple Music": (query) => `https://music.apple.com/search?term=${encodeURIComponent(query)}`,
  Deezer: (query) => `https://www.deezer.com/search/${encodeURIComponent(query)}`,
};

const sampleTracks = `Daft Punk - One More Time
Jorge Ben Jor - Taj Mahal
Billie Eilish - bad guy
Liniker - Baby 95
Fleetwood Mac - Dreams`;

const elements = {
  sourcePlatform: document.querySelector("#sourcePlatform"),
  targetPlatform: document.querySelector("#targetPlatform"),
  playlistName: document.querySelector("#playlistName"),
  spotifyClientId: document.querySelector("#spotifyClientId"),
  spotifyStatus: document.querySelector("#spotifyStatus"),
  spotifyRedirectUri: document.querySelector("#spotifyRedirectUri"),
  spotifyConnectButton: document.querySelector("#spotifyConnectButton"),
  spotifyMatchButton: document.querySelector("#spotifyMatchButton"),
  spotifyCreateButton: document.querySelector("#spotifyCreateButton"),
  fileInput: document.querySelector("#fileInput"),
  dropZone: document.querySelector("#dropZone"),
  playlistInput: document.querySelector("#playlistInput"),
  parseButton: document.querySelector("#parseButton"),
  sampleButton: document.querySelector("#sampleButton"),
  clearButton: document.querySelector("#clearButton"),
  copyButton: document.querySelector("#copyButton"),
  trackCount: document.querySelector("#trackCount"),
  matchScore: document.querySelector("#matchScore"),
  statusText: document.querySelector("#statusText"),
  trackList: document.querySelector("#trackList"),
};

let tracks = [];
let spotifyToken = readJson(storageKeys.spotifyToken);
let lastSpotifyPlaylistUrl = "";

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function getRedirectUri() {
  if (window.location.protocol === "file:") {
    return LOCAL_REDIRECT_URI;
  }

  if (PRODUCTION_REDIRECT_URI && window.location.hostname !== "127.0.0.1") {
    return PRODUCTION_REDIRECT_URI;
  }

  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/index.html")) {
    url.pathname = `${url.pathname.replace(/\/$/, "")}/index.html`;
  }
  return url.toString();
}

function isRunningFromFile() {
  return window.location.protocol === "file:";
}

function normalizeText(value) {
  return String(value)
    .replace(/^#EXTINF:.*?,/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  values.push(current.trim());
  return values;
}

function parseCsv(value) {
  const rows = value
    .trim()
    .split(/\r?\n/)
    .map(parseCsvLine)
    .filter((row) => row.some(Boolean));
  if (!rows.length) return [];

  const header = rows[0].map((entry) => entry.toLowerCase());
  const hasHeader = header.some((entry) => ["artist", "artista", "title", "titulo", "título", "name"].includes(entry));
  const artistIndex = hasHeader ? header.findIndex((entry) => ["artist", "artista"].includes(entry)) : 0;
  const titleIndex = hasHeader ? header.findIndex((entry) => ["title", "titulo", "título", "name", "musica", "música"].includes(entry)) : 1;
  const dataRows = hasHeader ? rows.slice(1) : rows;

  return dataRows
    .map((row) => {
      const artist = row[artistIndex] || "Artista não informado";
      const title = row[titleIndex] || row.find(Boolean);
      if (!title) return null;
      return { artist, title };
    })
    .filter(Boolean);
}

function parseLine(line) {
  const clean = normalizeText(line);

  if (!clean || clean.startsWith("#") || /^https?:\/\//i.test(clean)) {
    return null;
  }

  const separators = [" - ", " – ", " — ", ";", ","];
  const separator = separators.find((item) => clean.includes(item));

  if (!separator) {
    return { artist: "Artista não informado", title: clean };
  }

  const [artist, ...titleParts] = clean.split(separator);
  const title = titleParts.join(separator).trim();

  return {
    artist: artist.trim() || "Artista não informado",
    title: title || clean,
  };
}

function parseJson(value) {
  const parsed = JSON.parse(value);
  const list = Array.isArray(parsed) ? parsed : parsed.tracks || parsed.items || [];

  return list
    .map((item) => {
      const title = item.title || item.name || item.trackName || item.track?.name;
      const artist =
        item.artist ||
        item.artistName ||
        item.track?.artists?.map((entry) => entry.name).join(", ") ||
        item.artists?.map((entry) => entry.name || entry).join(", ");

      if (!title) return null;
      return { artist: artist || "Artista não informado", title };
    })
    .filter(Boolean);
}

function parsePlaylist(value) {
  const trimmed = value.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return parseJson(trimmed);
    } catch {
      setStatus("JSON inválido. Revise o arquivo e tente de novo.");
      return [];
    }
  }

  const firstLine = trimmed.split(/\r?\n/)[0];
  if (firstLine.includes(",") && /artist|artista|title|titulo|título|name|música|musica/i.test(firstLine)) {
    return parseCsv(trimmed);
  }

  return trimmed.split(/\r?\n/).map(parseLine).filter(Boolean);
}

function scoreTrack(track) {
  if (track.spotifyMatch) return track.spotifyScore;

  const hasArtist = track.artist && track.artist !== "Artista não informado";
  const titleWords = track.title.split(" ").filter(Boolean).length;
  const artistWords = hasArtist ? track.artist.split(" ").filter(Boolean).length : 0;
  const base = 52 + Math.min(titleWords * 7, 28) + Math.min(artistWords * 6, 18);
  return Math.min(base, 98);
}

function renderTracks() {
  elements.trackCount.textContent = tracks.length;

  if (!tracks.length) {
    elements.matchScore.textContent = "0%";
    elements.statusText.textContent = "Aguardando importação";
    elements.trackList.className = "track-list empty-state";
    elements.trackList.innerHTML = "<p>Nenhuma faixa carregada ainda.</p>";
    return;
  }

  const average = Math.round(tracks.reduce((sum, track) => sum + scoreTrack(track), 0) / tracks.length);
  const matched = tracks.filter((track) => track.spotifyMatch).length;
  elements.matchScore.textContent = `${average}%`;
  elements.statusText.textContent = matched
    ? `${matched}/${tracks.length} faixa${tracks.length === 1 ? "" : "s"} encontrada${matched === 1 ? "" : "s"} no Spotify`
    : `${tracks.length} faixa${tracks.length === 1 ? "" : "s"} pronta${tracks.length === 1 ? "" : "s"} para busca`;
  elements.trackList.className = "track-list";
  elements.trackList.innerHTML = tracks.map(renderTrack).join("");
}

function renderTrack(track) {
  const query = `${track.artist} ${track.title}`;
  const target = elements.targetPlatform.value;
  const score = scoreTrack(track);
  const scoreClass = score >= 82 ? "high" : score < 68 ? "low" : "";
  const spotifyMeta = track.spotifyMatch
    ? `<span class="spotify-match">${escapeHtml(track.spotifyMatch.name)} · ${escapeHtml(track.spotifyMatch.artists)}</span>`
    : `<span class="spotify-match muted">Ainda não buscada no Spotify</span>`;
  const href = track.spotifyMatch?.url || platforms[target](query);

  return `<article class="track-row">
    <div class="track-title">
      <strong>${escapeHtml(track.title)}</strong>
      <span>${escapeHtml(track.artist)}</span>
      ${spotifyMeta}
    </div>
    <div class="track-meta">
      <span class="score ${scoreClass}">${score}%</span>
      <a class="search-link" href="${escapeAttribute(href)}" target="_blank" rel="noreferrer">Buscar</a>
    </div>
  </article>`;
}

function updateTracks() {
  tracks = parsePlaylist(elements.playlistInput.value).map((track) => ({
    ...track,
    score: scoreTrack(track),
  }));
  renderTracks();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return entities[char];
  });
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function setStatus(message) {
  elements.statusText.textContent = message;
}

function playlistAsText() {
  return tracks.map((track) => `${track.artist} - ${track.title}`).join("\n");
}

function hasValidToken() {
  return spotifyToken?.access_token && Date.now() < spotifyToken.expires_at - 30000;
}

async function getSpotifyAccessToken() {
  if (hasValidToken()) return spotifyToken.access_token;

  const clientId = CONFIGURED_SPOTIFY_CLIENT_ID || localStorage.getItem(storageKeys.spotifyClientId);
  if (!spotifyToken?.refresh_token || !clientId) {
    throw new Error("Conecte o Spotify antes de continuar.");
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "refresh_token",
    refresh_token: spotifyToken.refresh_token,
  });

  const response = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await response.json();

  if (!response.ok) {
    spotifyToken = null;
    localStorage.removeItem(storageKeys.spotifyToken);
    updateSpotifyStatus();
    throw new Error(data.error_description || "Sessão do Spotify expirou. Conecte novamente.");
  }

    spotifyToken = {
      ...spotifyToken,
      ...data,
      refresh_token: data.refresh_token || spotifyToken.refresh_token,
      expires_at: Date.now() + data.expires_in * 1000,
      scope: SPOTIFY_SCOPES.join(" "),
    };
  localStorage.setItem(storageKeys.spotifyToken, JSON.stringify(spotifyToken));
  updateSpotifyStatus();
  return spotifyToken.access_token;
}

function updateSpotifyStatus() {
  elements.spotifyClientId.value = CONFIGURED_SPOTIFY_CLIENT_ID || localStorage.getItem(storageKeys.spotifyClientId) || "";
  elements.spotifyClientId.disabled = Boolean(CONFIGURED_SPOTIFY_CLIENT_ID);
  elements.spotifyRedirectUri.textContent = `Redirect URI: ${getRedirectUri()}`;

  if (hasValidToken()) {
    elements.spotifyStatus.textContent = "Conectado";
    elements.spotifyConnectButton.textContent = "Reconectar";
    return;
  }

  elements.spotifyStatus.textContent = "Desconectado";
  elements.spotifyConnectButton.textContent = "Conectar";
}

function randomString(length = 64) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => chars[byte % chars.length]).join("");
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  return crypto.subtle.digest("SHA-256", data);
}

function base64UrlEncode(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function startSpotifyLogin() {
  if (isRunningFromFile()) {
    setStatus(`Abra pelo servidor local antes de conectar: ${LOCAL_REDIRECT_URI}`);
    return;
  }

  const clientId = CONFIGURED_SPOTIFY_CLIENT_ID || elements.spotifyClientId.value.trim();
  if (!clientId) {
    setStatus("Cole o Client ID do Spotify antes de conectar.");
    elements.spotifyClientId.focus();
    return;
  }

  localStorage.setItem(storageKeys.spotifyClientId, clientId);
  localStorage.setItem(storageKeys.pendingInput, elements.playlistInput.value);
  localStorage.setItem(storageKeys.pendingName, elements.playlistName.value);

  const verifier = randomString();
  const state = randomString(24);
  const challenge = base64UrlEncode(await sha256(verifier));

  localStorage.setItem(storageKeys.spotifyCodeVerifier, verifier);
  localStorage.setItem(storageKeys.spotifyState, state);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: getRedirectUri(),
    scope: SPOTIFY_SCOPES.join(" "),
    show_dialog: "true",
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
  });

  window.location.href = `${SPOTIFY_AUTH_URL}?${params.toString()}`;
}

async function handleSpotifyCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");

  if (error) {
    setStatus(`Spotify recusou a conexão: ${error}`);
    history.replaceState({}, "", getRedirectUri());
    return;
  }

  if (!code) return;

  const expectedState = localStorage.getItem(storageKeys.spotifyState);
  const verifier = localStorage.getItem(storageKeys.spotifyCodeVerifier);
  const clientId = CONFIGURED_SPOTIFY_CLIENT_ID || localStorage.getItem(storageKeys.spotifyClientId);

  history.replaceState({}, "", getRedirectUri());

  if (!state || state !== expectedState || !verifier || !clientId) {
    setStatus("Não foi possível validar o retorno do Spotify. Tente conectar de novo.");
    return;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "authorization_code",
    code,
    redirect_uri: getRedirectUri(),
    code_verifier: verifier,
  });

  try {
    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error_description || data.error || "Falha ao autenticar.");
    }

    spotifyToken = {
      ...data,
      expires_at: Date.now() + data.expires_in * 1000,
      scope: SPOTIFY_SCOPES.join(" "),
    };
    localStorage.setItem(storageKeys.spotifyToken, JSON.stringify(spotifyToken));
    localStorage.removeItem(storageKeys.spotifyCodeVerifier);
    localStorage.removeItem(storageKeys.spotifyState);

    elements.playlistInput.value = localStorage.getItem(storageKeys.pendingInput) || elements.playlistInput.value;
    elements.playlistName.value = localStorage.getItem(storageKeys.pendingName) || elements.playlistName.value;
    localStorage.removeItem(storageKeys.pendingInput);
    localStorage.removeItem(storageKeys.pendingName);

    updateTracks();
    updateSpotifyStatus();
    setStatus("Spotify conectado. Agora dá para encontrar as faixas e criar a playlist.");
  } catch (errorMessage) {
    setStatus(`Erro no login Spotify: ${errorMessage.message}`);
  }
}

async function spotifyRequest(path, options = {}) {
  const accessToken = await getSpotifyAccessToken();

  const response = await fetch(`${SPOTIFY_API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (response.status === 401) {
    spotifyToken = null;
    localStorage.removeItem(storageKeys.spotifyToken);
    updateSpotifyStatus();
    throw new Error("Sessão do Spotify expirou. Conecte novamente.");
  }

  if (response.status === 204) return null;

  const data = await response.json();
  if (!response.ok) {
    const message = data.error?.message || "Erro ao chamar a API do Spotify.";
    if (response.status === 403) {
      throw new Error(`${message} Falhou em ${path}. Reconecte o Spotify e aceite as permissões de playlist.`);
    }
    throw new Error(message);
  }

  return data;
}

function normalizeForCompare(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function spotifyMatchScore(track, candidate) {
  const expectedTitle = normalizeForCompare(track.title);
  const expectedArtist = normalizeForCompare(track.artist);
  const foundTitle = normalizeForCompare(candidate.name);
  const foundArtists = normalizeForCompare(candidate.artists.map((artist) => artist.name).join(" "));
  let score = 50;

  if (foundTitle === expectedTitle) score += 30;
  else if (foundTitle.includes(expectedTitle) || expectedTitle.includes(foundTitle)) score += 18;

  if (expectedArtist !== "artista nao informado") {
    if (foundArtists.includes(expectedArtist)) score += 20;
    else if (expectedArtist.split(" ").some((part) => part.length > 2 && foundArtists.includes(part))) score += 10;
  }

  return Math.min(score, 100);
}

async function searchSpotifyTrack(track) {
  const query =
    track.artist && track.artist !== "Artista não informado" ? `${track.artist} ${track.title}` : track.title;

  const params = new URLSearchParams({
    q: query,
    type: "track",
    limit: "5",
  });

  const data = await spotifyRequest(`/search?${params.toString()}`, {
    headers: { "Content-Type": "application/json" },
  });
  const candidates = data.tracks?.items || [];
  if (!candidates.length) return null;

  const [best] = candidates
    .map((candidate) => ({
      candidate,
      score: spotifyMatchScore(track, candidate),
    }))
    .sort((left, right) => right.score - left.score);

  return {
    id: best.candidate.id,
    uri: best.candidate.uri,
    name: best.candidate.name,
    artists: best.candidate.artists.map((artist) => artist.name).join(", "),
    url: best.candidate.external_urls.spotify,
    score: best.score,
  };
}

async function matchSpotifyTracks() {
  if (!tracks.length) updateTracks();
  if (!tracks.length) {
    setStatus("Adicione faixas antes de buscar no Spotify.");
    return;
  }

  try {
    setStatus("Buscando faixas no Spotify...");
    elements.spotifyMatchButton.disabled = true;

    for (let index = 0; index < tracks.length; index += 1) {
      setStatus(`Buscando no Spotify: ${index + 1}/${tracks.length}`);
      const match = await searchSpotifyTrack(tracks[index]);
      tracks[index] = {
        ...tracks[index],
        spotifyMatch: match,
        spotifyScore: match?.score || 45,
      };
      renderTracks();
    }

    const matched = tracks.filter((track) => track.spotifyMatch).length;
    setStatus(`${matched}/${tracks.length} faixas encontradas no Spotify.`);
    return true;
  } catch (error) {
    setStatus(error.message);
    return false;
  } finally {
    elements.spotifyMatchButton.disabled = false;
  }
}

async function createSpotifyPlaylist() {
  lastSpotifyPlaylistUrl = "";
  if (!tracks.length) updateTracks();
  if (!tracks.some((track) => track.spotifyMatch)) {
    const matched = await matchSpotifyTracks();
    if (!matched) return;
  }

  const uris = [...new Set(tracks.map((track) => track.spotifyMatch?.uri).filter(Boolean))];
  if (!uris.length) {
    setStatus("Nenhuma faixa encontrada para criar a playlist.");
    return;
  }

  try {
    elements.spotifyCreateButton.disabled = true;
    setStatus(`Criando playlist no Spotify com ${uris.length} faixa${uris.length === 1 ? "" : "s"}...`);

    const playlist = await spotifyRequest("/me/playlists", {
      method: "POST",
      body: JSON.stringify({
        name: elements.playlistName.value.trim() || "Playlist Bridge",
        public: false,
        description: "Criada automaticamente pelo Playlist Bridge.",
      }),
    });

    let added = 0;
    for (let index = 0; index < uris.length; index += 100) {
      const batch = uris.slice(index, index + 100);
      setStatus(`Adicionando faixas no Spotify: ${Math.min(index + batch.length, uris.length)}/${uris.length}`);
      const result = await spotifyRequest(`/playlists/${playlist.id}/items`, {
        method: "POST",
        body: JSON.stringify({ uris: batch }),
      });
      if (!result?.snapshot_id) {
        throw new Error("Spotify criou a playlist, mas não confirmou a adição das faixas.");
      }
      added += batch.length;
    }

    lastSpotifyPlaylistUrl = playlist.external_urls.spotify;
    setStatus(`Playlist criada com ${added} faixa${added === 1 ? "" : "s"}: ${playlist.name}`);
    window.open(playlist.external_urls.spotify, "_blank", "noopener,noreferrer");
  } catch (error) {
    const suffix = lastSpotifyPlaylistUrl ? ` Abra a playlist criada: ${lastSpotifyPlaylistUrl}` : "";
    setStatus(`${error.message}${suffix}`);
  } finally {
    elements.spotifyCreateButton.disabled = false;
  }
}

function ensureTracksBeforeExport() {
  if (!tracks.length) updateTracks();
  if (!tracks.length) {
    setStatus("Adicione faixas antes de copiar.");
    return false;
  }
  return true;
}

elements.parseButton.addEventListener("click", updateTracks);

elements.sampleButton.addEventListener("click", () => {
  elements.playlistInput.value = sampleTracks;
  elements.playlistName.value = "Groove de sexta";
  updateTracks();
});

elements.clearButton.addEventListener("click", () => {
  elements.playlistInput.value = "";
  tracks = [];
  renderTracks();
});

elements.targetPlatform.addEventListener("change", renderTracks);

elements.spotifyClientId.addEventListener("change", () => {
  localStorage.setItem(storageKeys.spotifyClientId, elements.spotifyClientId.value.trim());
});

elements.spotifyConnectButton.addEventListener("click", startSpotifyLogin);
elements.spotifyMatchButton.addEventListener("click", matchSpotifyTracks);
elements.spotifyCreateButton.addEventListener("click", createSpotifyPlaylist);

elements.copyButton.addEventListener("click", async () => {
  if (!ensureTracksBeforeExport()) return;

  try {
    await navigator.clipboard.writeText(playlistAsText());
    setStatus("Lista copiada.");
  } catch {
    setStatus("O navegador bloqueou a cópia automática.");
  }
});

async function readFile(file) {
  elements.playlistInput.value = await file.text();
  if (!elements.playlistName.value || elements.playlistName.value === "Minha playlist convertida") {
    elements.playlistName.value = file.name.replace(/\.[^.]+$/, "");
  }
  updateTracks();
}

elements.fileInput.addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  await readFile(file);
});

["dragenter", "dragover"].forEach((eventName) => {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("dragging");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("dragging");
  });
});

elements.dropZone.addEventListener("drop", async (event) => {
  const [file] = event.dataTransfer.files;
  if (!file) return;
  await readFile(file);
});

handleSpotifyCallback().finally(() => {
  updateSpotifyStatus();
  renderTracks();
  if (isRunningFromFile()) {
    setStatus(`Para conectar ao Spotify, rode "node serve.mjs" e abra ${LOCAL_REDIRECT_URI}`);
  }
});
