(function () {
    let viewport = document.querySelector('meta[name="viewport" i]');
    if (!viewport) {
        viewport = document.createElement('meta');
        viewport.name = 'viewport';
        document.head.appendChild(viewport);
    }
    const options = viewport.content.split(/[,;]/).map(value => value.trim())
        .filter(value => value && !/^viewport-fit\s*=/i.test(value));
    viewport.content = [...options, 'viewport-fit=cover'].join(', ');

    const ring = document.createElement('span');
    ring.className = 'lampyris-focus-ring';
    ring.setAttribute('aria-hidden', 'true');
    const focusStyle = document.createElement('style');
    focusStyle.textContent = `
        .head__action.appleTV_showadvancedmenu { display: none !important; }
        .card-episode.focus:has(> .lampyris-focus-ring) .full-episode::after { display: none !important; }
        .category-full:has(> .all-releases-card) {
            width: 100%;
            box-sizing: border-box;
            padding-inline: 1em;
            column-gap: 0;
        }
        .category-full > .card.all-releases-card {
            box-sizing: border-box;
            flex: 0 0 calc(100% / 6) !important;
            width: calc(100% / 6) !important;
            max-width: none !important;
            min-width: 0;
            margin-inline: 0;
        }
        .card:has(> .card__view) > .card__title {
            display: -webkit-box !important;
            visibility: visible !important;
            opacity: 1 !important;
            margin-top: .45em;
            line-height: 1.2;
            -webkit-box-orient: vertical;
            -webkit-line-clamp: 2;
            overflow: hidden;
        }
    `;
    document.head.appendChild(focusStyle);
    ring.style.cssText = 'position:absolute;inset:0;box-sizing:border-box;border:6px solid #ffda36;border-radius:12px;box-shadow:inset 0 0 0 2px #161616;z-index:2147483646;pointer-events:none';
    const posterSelector = '.card:has(> .card__view)';
    function restoreTitle(card) {
        const data = card.card_data;
        const name = data && (data.title || data.name || data.original_title || data.original_name);
        if (!name) return;
        let title = card.querySelector(':scope > .card__title');
        if (!title) {
            title = document.createElement('div');
            title.className = 'card__title';
            card.querySelector(':scope > .card__view').after(title);
        }
        if (!title.textContent.trim()) title.textContent = name;
    }
    function restorePosters(root) {
        const settingsSelector = '.settings-folder.appletv-setting';
        const folders = root.matches(settingsSelector) ? [root] : root.querySelectorAll(settingsSelector);
        for (const folder of folders) {
            const $ = window.jQuery || window.$;
            if (folder.dataset.component === 'lampyris-server') continue;
            const name = folder.querySelector('.settings-folder__name');
            if (!name) continue;
            folder.dataset.component = 'lampyris-server';
            folder.setAttribute('data-static', 'true');
            name.textContent = 'Адрес';
            const icon = folder.querySelector('.settings-folder__icon');
            if (icon) icon.textContent = '⌁';
            if ($) $(folder).off('hover:enter').on('hover:enter', () => window.location.assign('lampa://showadvancedmenu'));
        }
        if (root.matches(posterSelector)) restoreTitle(root);
        root.querySelectorAll(posterSelector).forEach(restoreTitle);
    }
    document.addEventListener('focus', event => {
        if (event.target.matches?.('.simple-keyboard-input')) event.target.readOnly = true;
    }, true);
    restorePosters(document.body);
    new MutationObserver(records => {
        for (const record of records) {
            for (const node of record.addedNodes) {
                if (node.nodeType === 1 && node !== ring) restorePosters(node);
            }
        }
    }).observe(document.body, { childList: true, subtree: true });

    function highlightCard(target) {
        ring.remove();
        if (!target.matches('.card, .selector[class*="card"], .selector:has(.card__view)')) return;
        if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
        const poster = target.querySelector(':scope > .card__view');
        (poster || target).appendChild(ring);
    }
    document.addEventListener('hover:focus', event => highlightCard(event.target), true);
    const initialCard = document.querySelector('.selector.focus');
    if (initialCard) highlightCard(initialCard);

    let editingSearch = false;
    window.lampyrisEditKeyboardField = async function () {
        const selector = '.simple-keyboard input.simple-keyboard-input, .simple-keyboard textarea.simple-keyboard-input';
        const active = document.activeElement;
        const field = active?.matches?.(selector) ? active :
            Array.from(document.querySelectorAll(selector)).find(element => element.getClientRects().length);
        if (!field || editingSearch) return;
        editingSearch = true;
        field.readOnly = true;
        field.blur();
        let value;
        try {
            value = await window.webkit.messageHandlers.lampyrisSearch.postMessage(field.value);
        } catch {
            return;
        } finally {
            editingSearch = false;
        }
        if (value === null || !field.isConnected) return;
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    };

    const keys = {
        13: ['Enter', 'Enter'],
        27: ['Escape', 'Escape'],
        37: ['ArrowLeft', 'ArrowLeft'],
        38: ['ArrowUp', 'ArrowUp'],
        39: ['ArrowRight', 'ArrowRight'],
        40: ['ArrowDown', 'ArrowDown']
    };

    window.lampyrisTVKey = function (keyCode) {
        if (keyCode === 13 && document.querySelector('.simple-keyboard-input.focus, .simple-keyboard-input:focus')) {
            window.lampyrisEditKeyboardField();
            return;
        }
        if (keyCode === 13 && document.querySelector('.settings-folder[data-component="lampyris-server"].focus, .settings-folder.appletv-setting.focus')) {
            window.location.assign('lampa://showadvancedmenu');
            return;
        }
        const controller = window.Lampa?.Controller;
        const direction = {37: 'left', 38: 'up', 39: 'right', 40: 'down'}[keyCode];
        if (direction && typeof controller?.move === 'function') {
            controller.move(direction);
            return;
        }
        if (keyCode === 13 && typeof controller?.enter === 'function') {
            controller.enter();
            return;
        }
        if (keyCode === 27 && typeof controller?.back === 'function') {
            controller.back();
            return;
        }
        const [key, code] = keys[keyCode];
        const target = document.activeElement || document.body || document;
        for (const type of ['keydown', 'keyup']) {
            const event = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true });
            Object.defineProperties(event, {
                keyCode: { value: keyCode },
                which: { value: keyCode }
            });
            target.dispatchEvent(event);
        }
    };

    window.lampyrisStreamCredentials = function (address) {
        const storage = window.Lampa && window.Lampa.Storage;
        if (!storage || !storage.field('torrserver_auth')) return null;
        const primary = storage.get('torrserver_url');
        const secondary = storage.get('torrserver_url_two');
        const active = storage.field('torrserver_use_link') === 'two'
            ? secondary || primary : primary || secondary;
        if (!active) return null;
        let server, stream;
        try {
            server = new URL(/^https?:\/\//i.test(active) ? active : window.location.protocol + '//' + active);
            stream = new URL(address);
        } catch { return null; }
        const base = server.pathname.replace(/\/+$/, '');
        const host = stream.hostname;
        const local = host === 'localhost' || host.endsWith('.local') ||
            /^[a-z0-9-]+$/i.test(host) || /^\[(?:::1\]|f[cd]|fe[89ab])/i.test(host) ||
            (/^\d+\.\d+\.\d+\.\d+$/.test(host) && /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)\./.test(host));
        const direct = stream.pathname.startsWith(base + '/stream/') && stream.searchParams.has('link');
        const gst = stream.pathname.startsWith(base + '/gst/') && stream.pathname.endsWith('/master.m3u8');
        if (!(stream.protocol === 'https:' || (stream.protocol === 'http:' && local)) || stream.origin !== server.origin ||
            stream.username || stream.password ||
            !(direct || gst) ||
            !stream.searchParams.has('index')) return null;
        const user = storage.get('torrserver_login');
        const password = storage.value('torrserver_password');
        return user && password ? [user, password] : null;
    };

    function configureLampa() {
        const storage = window.Lampa && window.Lampa.Storage;
        if (!storage) return;
        window.lampyrisRefreshLibrary = () => {
            const events = window.Lampa.Listener;
            events?.send?.('lampac', { name: 'bookmark_pullFromServer' });
            events?.send?.('lampac', { type: 'timecode_pullFromServer' });
        };
        window.Lampa.Settings?.listener?.follow('open', event => {
            if (event.name !== 'main' || document.documentElement.hasAttribute('data-lampyris-media-settings')) return;
            // Lampa initializes focus from the menu rows. CSS-hidden rows can still take that focus.
            event.body.find('.settings-folder:is([data-component="player"], [data-component="parser"], ' +
                '[data-component="server"], [data-component="account"], [data-component="lampyris-server"], .appletv-setting)').remove();
        });
        const editor = window.Lampa.Input;
        if (editor && typeof editor.edit === 'function') {
            const edit = editor.edit;
            editor.edit = function (params, callback) {
                if (params && (params.password || /парол|password/i.test(params.title || '')) &&
                    typeof callback === 'function') {
                    const password = window.prompt('lampyris:password');
                    if (password) callback(password);
                    return;
                }
                if (typeof callback === 'function' && storage.get('keyboard_type', 'lampa') !== 'lampa') {
                    window.webkit.messageHandlers.lampyrisSearch.postMessage(String(params?.value ?? ''))
                        .then(text => { if (typeof text === 'string') callback(text); })
                        .catch(() => {});
                    return;
                }
                return edit.apply(this, arguments);
            };
        }
        if (storage.get('platform', '') !== 'apple_tv') storage.set('platform', 'apple_tv', true);
        if (storage.get('navigation_type', '') !== 'controll') storage.set('navigation_type', 'controll', true);
        storage.set('apple_tv_client', 'lampyristv');
        let fullCard;
        window.Lampa.Listener?.follow('full', event => {
            if (!['start', 'complite'].includes(event.type)) return;
            const card = event.data?.movie || event.object?.card;
            if (!card) return;
            const root = event.body?.[0] || event.body;
            const image = root?.querySelector?.('.full-start-new__poster img, .full-start__poster img, img.full--poster') || root?.querySelector?.('.full-start__background');
            fullCard = { ...card, image };
        });
        let selectedRelease;
        window.Lampa.Listener?.follow('torrent', event => {
            if (event.type === 'onenter') selectedRelease = event.element;
        });
        function torrentDetails(entry, current) {
            const hash = entry.torrent_hash || current.torrent_hash;
            if (!hash) return '';
            const magnet = selectedRelease?.MagnetUri || selectedRelease?.Link || '';
            const matched = magnet.match(/urn:btih:([a-z0-9]+)/i)?.[1]?.toLowerCase() === String(hash).toLowerCase();
            const release = matched ? selectedRelease : null;
            const rows = [];
            if (release?.Title) rows.push('Раздача   ' + release.Title);
            if (release?.Tracker) rows.push('Трекер   ' + release.Tracker);
            if (entry.path || entry.title) rows.push('Файл   ' + (entry.path || entry.title));
            if (entry.size) rows.push('Размер файла   ' + entry.size);
            if (release?.Seeders != null || release?.Peers != null)
                rows.push('По данным трекера   сиды: ' + (release.Seeders ?? '—') + '   пиры: ' + (release.Peers ?? '—'));
            const streams = entry.ffprobe || current.ffprobe;
            if (Array.isArray(streams)) {
                const tracks = streams.filter(s => s?.codec_type === 'audio').map(s =>
                    [s.tags?.language, s.tags?.title, s.codec_name, s.channel_layout].filter(Boolean).join(' · '));
                if (tracks.some(Boolean)) rows.push('Аудиодорожки раздачи   ' + [...new Set(tracks.filter(Boolean))].join(' / '));
            }
            return rows.join('\n');
        }
        const torr = window.Lampa.Torserver;
        const torrent = window.Lampa.Torrent;
        if (typeof torr?.my === 'function' && typeof torrent?.open === 'function') {
            let library = new Map();
            const my = torr.my;
            torr.my = function (success, ...args) {
                return my.call(this, rows => {
                    if (Array.isArray(rows)) library = new Map(rows.map(row => [row.hash, row]));
                    success(rows);
                }, ...args);
            };
            const open = torrent.open;
            torrent.open = function (hash, movie, ...args) {
                const row = library.get(hash);
                if (row && window.Lampa.Activity?.active?.()?.component === 'mytorrents') {
                    const stored = row.data?.movie;
                    const card = { ...stored, ...movie };
                    if (!card.name && !card.title) card.title = row.title?.replace(/^\[LAMPA\]\s*/, '');
                    if (!card.poster_path && !card.poster) card.poster = row.poster;
                    return open.call(this, hash, card, ...args);
                }
                return open.call(this, hash, movie, ...args);
            };
        }
        let torrentSelection;
        window.Lampa.Listener?.follow('torrent_file', event => {
            if (event.type === 'render' && event.element && event.params?.movie) {
                const card = event.params.movie;
                const poster = [card.poster_path && window.Lampa.Api?.img?.(card.poster_path, 'w500'), card.poster, card.img]
                    .find(value => typeof value === 'string' && value && !/img_broken/i.test(value));
                if (poster) event.element.background = poster;
            }
            if (event.type === 'onenter') torrentSelection = { ...event.element, card: event.params?.movie || event.element?.card };
        });
        let lastExternal;
        window.Lampa.Player?.listener?.follow('external', data => { lastExternal = data; captureInfuseNames(data); });
        const pageSession = Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
        let progressSession = 0;
        const progressWriters = new Map();
        window.lampyrisSaveProgress = (token, time, duration) => {
            if (Number.isFinite(time) && time >= 0 && Number.isFinite(duration) && duration >= 0) progressWriters.get(token)?.(time, duration);
        };
        const mediaExtension = /\.(mkv|mp4|m4v|mov|avi|ts|m2ts|webm|m3u8)$/i;
        function infuseName(url, entry, item, card, season, episode) {
            let stream;
            try { stream = new URL(url); } catch { return ''; }
            const leaf = value => typeof value === 'string' ? value.trim().split(/[\\/]/).pop() : '';
            let segment = stream.pathname.split('/').pop();
            try { segment = decodeURIComponent(segment); } catch {}
            const candidates = [item.filename, item.path, entry.filename, entry.path,
                item.name, item.title, entry.name, entry.title,
                stream.searchParams.get('filename'), segment].map(leaf);
            const useful = value => value && !/^(?:file|movie|video|download|stream|master|index|[a-f0-9-]{20,}|\d+)(?:\..*)?$/i.test(value);
            const file = candidates.find(name => useful(name) && mediaExtension.test(name));
            const text = [card?.title, card?.name, card?.original_title, card?.original_name, entry.first_title, item.first_title, item.title, item.name, entry.title, entry.name]
                .find(value => typeof value === 'string' && useful(value.trim()) && !/^https?:/i.test(value) && !mediaExtension.test(value.trim()));
            if (!text) return file || '';
            let title = text.trim().replace(/[\\/]/g, ' ');
            if (episode != null && !/s\d+e\d+/i.test(title))
                title += ' S' + String(season ?? 1).padStart(2,'0') + 'E' + String(episode).padStart(2,'0');
            else if (episode == null && season != null) {
                const label = [entry.episode_title, entry.episode_name, entry.title, entry.name].find(v =>
                    typeof v === 'string' && useful(v.trim()) && !mediaExtension.test(v) && !/[\\/]/.test(v) && v.trim() !== text.trim());
                if (label) title += ' — ' + label.trim();
            } else if (episode == null) {
                const year = String(card?.release_date || '').slice(0,4);
                if (/^\d{4}$/.test(year) && !title.includes(year)) title += ' (' + year + ')';
            }
            const ext = candidates.map(name => name.match(mediaExtension)?.[0]).find(Boolean) || '';
            return title + ext;
        }
        const torBoxResolvers = new Map();
        let queueNumber = 0;
        window.lampyrisTorBoxQueue = (cell, selected, files, card, timeline, resolveFile) => {
            torBoxResolvers.clear();
            queueNumber++;
            const entries = files.map(file => {
                const active = file.id === selected.id;
                const key = [pageSession, queueNumber, file.id].join('/');
                const timing = active ? cell.timeline : timeline(file);
                torBoxResolvers.set(key, () => new Promise((done, fail) => resolveFile(file.id, done, fail)));
                return { url: active ? cell.url : new URL('/.lampyris-torbox/' + key, window.location.href).href,
                    torBoxKey: key, card, title: file.name, filename: file.name, path: file.path,
                    season: file.season, episode: file.episode, timeline: timing, torrent_hash: cell.torrent_hash };
            });
            const playing = entries.find(entry => entry.url === cell.url);
            if (playing) Object.assign(cell, playing, { playlist: entries });
        };
        window.lampyrisResolveTorBox = key => torBoxResolvers.get(key)?.();
        function torrentStatURL(address) {
            try {
                const stream = new URL(address);
                const server = new URL(window.Lampa.Torserver.url(), window.location.href);
                if (stream.origin !== server.origin) return '';
                const base = server.pathname.replace(/\/+$/, '');
                if (stream.pathname.startsWith(base + '/stream/') && stream.searchParams.has('link') && stream.searchParams.has('index')) {
                    stream.searchParams.delete('play');
                    stream.searchParams.delete('preload');
                    stream.searchParams.set('stat', '');
                    return stream.href;
                }
                if (stream.pathname.startsWith(base + '/gst/') && /\/gst\/[a-f0-9]{40}\/master\.m3u8$/i.test(stream.pathname)) {
                    stream.pathname = stream.pathname.replace(/master\.m3u8$/, 'heartbeat');
                    return stream.href;
                }
            } catch {}
            return '';
        }
        window.lampyrisTorrentStats = async address => {
            const url = torrentStatURL(address);
            if (!url) return '';
            const credentials = window.lampyrisStreamCredentials(address);
            const headers = {};
            if (credentials) headers.Authorization = 'Basic ' + btoa(unescape(encodeURIComponent(credentials.join(':'))));
            const response = await fetch(url, { headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500) });
            if (!response.ok) return '';
            const body = await response.json();
            const stats = body.Torrent || body;
            const rows = [];
            if (Number.isFinite(stats.download_speed)) rows.push('Загрузка торрента   ' + (stats.download_speed * 8 / 1e6).toFixed(2) + ' Мбит/с');
            if (Number.isFinite(stats.active_peers)) rows.push('Активные пиры   ' + stats.active_peers);
            return rows.join('\n');
        };
        window.lampyrisPlaybackItems = (address, playlist, segments) => {
            const L = window.Lampa;
            const resolve = value => {
                if (typeof value !== 'string' || !value) return '';
                try { return new URL(L.Torserver?.toPlayUrl?.(value) || value, window.location.href).href; }
                catch { return ''; }
            };
            function streamKey(value) {
                const resolved = resolve(value);
                if (!resolved) return '';
                const u = new URL(resolved);
                const hash = u.searchParams.get('link');
                const index = u.searchParams.get('index');
                if (hash && index && u.pathname.includes('/stream/'))
                    return JSON.stringify([u.origin, u.pathname.split('/stream/')[0], hash, index]);
                return resolved.replace(/%[0-9a-f]{2}/gi, escape => escape.toUpperCase());
            }
            const target = streamKey(address);

            const matches = item => item && (streamKey(item.url) === target ||
                Object.values(item.quality || {}).some(value => streamKey(value) === target));
            const candidates = [lastExternal, L.Player?.playdata?.(), torrentSelection].filter(matches);
            const current = candidates[0] || {};
            const matchingCards = candidates.flatMap(data => [data.card, data.movie]);
            const lists = [...candidates.map(data => data.playlist), playlist, L.PlayerPlaylist?.get?.()]
                .filter(list => Array.isArray(list) && list.some(matches));
            const items = lists.reduce((best, list) => list.length > best.length ? list : best, []);
            if (!items.length) items.push(current);
            const index = Math.max(0, items.findIndex(matches));
            const active = L.Activity?.active?.();
            // Provider screens can sit above the detail page without carrying its movie.
            const history = L.Activity?.all?.() || [];
            let detail;
            for (let i = history.length - 1; i >= 0; --i) {
                const page = history[i];
                if (page.component === 'full') {
                    detail = page.movie || page.card ||
                        (page.id != null && String(page.id) === String(fullCard?.id) ? fullCard : null);
                    break;
                }
                if (['main', 'category', 'search', 'favorite'].includes(page.component)) break;
            }
            progressSession++;
            progressWriters.clear();
            const results = items.flatMap((item, i) => {
                if (!item || item.separator) return [];
                const selected = i === index;
                const url = selected ? address : resolve(item?.url);
                if (!/^https?:\/\//i.test(url)) return [];
                const timing = (selected && (segments || current.segments)) || item.segments;
                const entry = selected ? { ...item, ...current } : item;
                const cards = [entry.card, entry.movie, current.card, current.movie, ...matchingCards, active?.movie, active?.card, detail];
                const fromDetail = ['online', 'torrents', 'torrent'].includes(active?.component);
                const sameTitle = entry.first_title && [fullCard?.name, fullCard?.title].includes(entry.first_title);
                const card = cards.find(candidate => candidate?.id) || ((fromDetail || sameTitle) ? fullCard : null);
                const remembered = card && fullCard && String(card.id) === String(fullCard.id) ? fullCard : null;
                const coverCards = [remembered, ...cards, card];
                const titleCard = coverCards.find(candidate => candidate?.title || candidate?.name || candidate?.original_title || candidate?.original_name);
                const images = [...coverCards, entry, ...candidates].filter(Boolean);
                const artworkSources = [
                    ...images.flatMap(c => [c.backdrop_path, c.desktopBackdrop]),
                    ...images.flatMap(c => [c.poster_path, c.poster, c.img, c.image?.currentSrc, c.image?.src, c.background_image, c.thumbnail])
                ];
                let artwork = '';
                for (const source of artworkSources) {
                    if (typeof source !== 'string' || !source.trim() || /img_broken|^data:/i.test(source)) continue;
                    try {
                        const path = /^\/[\w.-]+$/.test(source) ? L.Api.img(source, 'original') : source;
                        const url = new URL(path, window.location.href);
                        if (!/^https?:$/.test(url.protocol)) continue;
                        if (!url.search && /\/t\/p\/w\d+\//.test(url.pathname))
                            url.pathname = url.pathname.replace(/(\/t\/p\/)w\d+\//, '$1original/');
                        artwork = url.href;
                        break;
                    } catch {}
                }
                const source = entry.timeline || item.timeline;
                const episodeText = [entry.title, entry.filename, entry.path, url].join(' ');
                const tagged = episodeText.match(/S(\d{1,2})[. :_-]*E(\d{1,3})/i);
                const episode = Number(entry.episode || entry.episode_number || source?.episode || tagged?.[2] ||
                    entry.title?.match?.(/(?:серия|episode)\s*(\d+)/i)?.[1]) || null;
                const series = episode !== null || card?.media_type === 'tv' || card?.original_name || card?.first_air_date || card?.number_of_seasons;
                const season = series ? Number(entry.season ?? entry.season_number ?? source?.season ?? tagged?.[1] ??
                    entry.title?.match?.(/\bS(\d+)\s*\//i)?.[1] ?? 1) : null;
                const linkCard = card && series && !card.original_name ? { ...card, original_name: card.name || true } : card;
                const link = (!series || episode) ? L.Timeline?.link?.(linkCard, season, episode) : null;
                const binding = link || (typeof source?.card === 'string' ? source : null);
                const identity = binding ? [binding.card, binding.season == null ? null : Number(binding.season),
                    binding.episode == null ? null : Number(binding.episode)] : null;
                const hash = source?.hash || (identity && L.Utils?.hash?.(JSON.stringify(identity)));
                const timeline = hash ? L.Timeline?.view?.(hash, link) : null;
                // Hash 0 is reserved by Lampa. Reading it with a card binding looks
                // up the latest linked record across hashes without writing a marker.
                const linked = binding && L.Timeline?.view?.(0, binding);
                const progress = [timeline, source, linked].filter(row => row &&
                    (Number(row.updated) > 0 || Number(row.time) > 0)).reduce((best, row) =>
                    !best || (Number(row.updated) || 0) > (Number(best.updated) || 0) ? row : best, null);
                const token = pageSession + ':' + progressSession + ':' + i;
                const profile = L.Timeline?.filename?.() || 'local';
                if (source?.handler || timeline?.handler) {
                    let historyChecked = false;
                    const profileID = storage.get('lampac_profile_id', '');
                    progressWriters.set(token, (time, duration) => {
                        if (profileID !== storage.get('lampac_profile_id', '') || profile !== (L.Timeline?.filename?.() || 'local')) return;
                        if (!historyChecked && time > 0 && card?.id && (card.title || card.name)) {
                            historyChecked = true;
                            if (!L.Favorite?.check?.(card)?.history) L.Favorite?.add?.('history', card, 100);
                        }
                        duration ||= Number(timeline?.duration) || Number(source?.duration) || 0;
                        const percent = duration > 0 ? Math.min(100, Math.round(time * 100 / duration)) : 0;
                        if (timeline?.handler && link) timeline.handler(percent, time, duration);
                        else if (source?.handler) source.handler(percent, time, duration);
                        else timeline.handler(percent, time, duration);
                        if (source) Object.assign(source, { percent, time, duration });
                    });
                }
                const filename = infuseName(url, { ...entry, first_title: entry.first_title || candidates.find(data => data.first_title)?.first_title }, item, titleCard, season, episode);
                const captured = infuseNames.get(infuseStreamKey(url));
                const displayName = titleCard ? (filename || captured || '') : (captured || filename);
                const title = displayName.replace(mediaExtension, '') || entry.first_title || entry.title || entry.name || '';
                return [{ url, token, selected, artwork, coverTitle: title, media: { seekStep: Number(storage.get('lampyris_mpv_seek_step', 10)), matchRate: String(storage.get('lampyris_mpv_match_rate', true)) !== 'false', torBoxKey: item.torBoxKey || '', statsAddress: !item.torBoxKey && torrentStatURL(url) ? url : '', torrentDetails: torrentDetails(entry, current), tmdb: Number(card?.id) || 0,
                    imdb: card?.imdb_id || card?.external_ids?.imdb_id || '', series: !!series,
                    season: Number(season) || 0, episode: Number(episode) || 0,
                    seriesKey: series && card?.id ? JSON.stringify([profile, card.id]) : '' }, resumeID: identity || hash ? JSON.stringify([profile, identity || hash]) : '',
                    filename,
                    duration: Number(progress?.duration) || Number(timeline?.duration) || Number(source?.duration) || 0,
                    resume: Number(progress?.time) || 0, resumeUpdated: Number(progress?.updated) || 0, title,
                    skip: Array.isArray(timing?.skip) ? timing.skip : [],
                    credentials: window.lampyrisStreamCredentials(url) }];
            });
            const playing = results.find(item => item.selected);
            if (playing?.media.episode && (current.torrent_hash || items[index]?.torrent_hash ||
                /\/(?:stream|gst)\//i.test(address))) {
                return results.filter(item => item.media.season === playing.media.season && item.media.episode > 0)
                    .sort((a, b) => a.media.episode - b.media.episode);
            }
            return results;
        };
        // A release opened directly from a torrent library can have only a filename.
        window.lampyrisMPVItems = async (address, playlist, segments) => {
            const items = window.lampyrisPlaybackItems(address, playlist, segments);
            const selected = items.find(row => row.selected);
            if (!selected) return items;
            const describe = row => {
                const text = row.title || '';
                const suffix = /(?:^|[ ._(\[-])((?:19|20)\d{2}|S\d{1,2}E\d{1,3}|(?:2160|1080|720)p|UHD|Blu-?Ray|WEB[.-]?DL|REMUX)(?=$|[ ._)\]-])/i.exec(text);
                const release = suffix && (!/^\d{4}$/.test(suffix[1]) || /(?:2160p|1080p|720p|UHD|Blu-?Ray|WEB[.-]?DL|REMUX|Hybrid)/i.test(text.slice(suffix.index)) || text.endsWith('(' + suffix[1] + ')'));
                const name = (release ? text.slice(0, suffix.index) : text).replace(/[._]+/g, ' ').trim();
                const year = text.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/)?.[1];
                return { name, year: release ? year : undefined, release: !!release };
            };
            const query = describe(selected);
            if (!query.name || (!query.release && selected.artwork)) return items;
            const series = selected.media.series;
            const format = (name, row, year) => {
                if (row.media.episode) return name + ' S' + String(row.media.season || 1).padStart(2, '0') + 'E' + String(row.media.episode).padStart(2, '0');
                return year && !series ? name + ' (' + year + ')' : name;
            };
            const related = items.filter(row => describe(row).name === query.name);
            if (query.release) for (const row of related) row.coverTitle = row.title = format(query.name, row, query.year);
            const api = window.Lampa.Api;
            if (selected.artwork || !api?.sources?.tmdb?.get) return items;
            const norm = str => String(str || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '');
            const type = series ? 'tv' : 'movie';
            const card = await new Promise(resolve => {
                const timer = setTimeout(() => resolve(null), 3000);
                const finish = result => { clearTimeout(timer); resolve(result); };
                try {
                    const done = data => {
                        const matches = (data?.results || []).filter(c =>
                            [c.title, c.name, c.original_title, c.original_name].some(t => norm(t) === norm(query.name)) &&
                            (!query.year || (c.release_date || c.first_air_date || '').startsWith(query.year)));
                        finish(matches.length === 1 ? matches[0] : null);
                    };
                    if (selected.media.tmdb) api.sources.tmdb.get(type + '/' + selected.media.tmdb, {}, finish, () => finish(null));
                    else api.sources.tmdb.get('search/' + type, { query: encodeURIComponent(query.name), page: 1 }, done, () => finish(null));
                } catch { finish(null); }
            });
            const imagePath = card?.backdrop_path || card?.poster_path;
            if (imagePath) {
                let artwork;
                try { artwork = new URL(api.img(imagePath, 'original'), window.location.href).href; }
                catch { return items; }
                for (const row of related) {
                    row.artwork ||= artwork;
                    if (query.release) row.coverTitle = row.title = format(card.title || card.name || query.name, row, query.year);
                }
            }
            return items;
        };
        function infuseStreamKey(value) {
            try {
                const stream = new URL(value, window.location.href);
                const hash = stream.searchParams.get('link');
                const index = stream.searchParams.get('index');
                if (hash && index && stream.pathname.includes('/stream/'))
                    return JSON.stringify([stream.origin, stream.pathname.split('/stream/')[0], hash, index]);
                return stream.href.replace(/%[0-9a-f]{2}/gi, part => part.toUpperCase());
            } catch { return ''; }
        }
        let infuseNames = new Map();
        function captureInfuseNames(data) {
            infuseNames = new Map();
            if (!data?.url) return;
            const active = window.Lampa.Activity?.active?.();
            const selectedKey = infuseStreamKey(data.url);
            const selection = torrentSelection?.url && infuseStreamKey(torrentSelection.url) === selectedKey ? torrentSelection : null;
            const card = data.card || data.movie || selection?.card || active?.movie || active?.card;
            for (const item of [...(Array.isArray(data.playlist) ? data.playlist : []), data]) {
                if (!item?.url) continue;
                const key = infuseStreamKey(item.url);
                const detail = item.card || item.movie || card;
                if (!(detail?.title || detail?.name || detail?.original_title || detail?.original_name || data.first_title || item.first_title)) continue;
                const tag = [item.filename, item.path, item.title, item.url].join(' ').match(/S(\d{1,2})[. :_-]*E(\d{1,3})/i);
                const episode = item.episode || item.episode_number || tag?.[2];
                const season = item.season ?? item.season_number ?? tag?.[1] ?? (detail?.media_type === 'tv' ? 1 : null);
                // The selected entry in a playlist can contain more episode detail than the launch object.
                if (infuseNames.has(key) && item === data) continue;
                infuseNames.set(key, infuseName(item.url, { ...item, first_title: item.first_title || data.first_title }, item, detail, season, episode));
            }
        }
        window.Lampa.Player?.listener?.follow('infuse_build_url', ({ data }) => captureInfuseNames(data));
        window.lampyrisInfuseItems = (address, playlist, segments, addresses) => {
            let items = [];
            try { items = window.lampyrisPlaybackItems(address, playlist, segments); }
            catch (error) { console.warn('Infuse playback metadata unavailable', error.name); }
            return Object.fromEntries(addresses.map(url => {
                const key = infuseStreamKey(url);
                const item = items.find(entry => infuseStreamKey(entry.url) === key);
                return [url, { ...item, filename: infuseNames.get(key) || item?.filename || '',
                    credentials: item?.credentials || window.lampyrisStreamCredentials(url) }];
            }));
        };
        function configurePlayers() {
            // Lampa's tvos key already sends lampa://video with the resolved stream URL.
            const api = window.Lampa.SettingsApi;
            const key = 'lampyris_mpv_match_rate';
            if (api && !api.getParam('player')?.some(row => row.param.name === key)) {
                api.addParam({
                    component: 'player', param: { name: key, type: 'trigger', default: true },
                    field: { name: 'Подстройка частоты экрана под фильм', description: 'Используется в mpv' },
                    onRender(item) {
                        queueMicrotask(() => {
                            const row = item[0];
                            if (row.parentElement) row.parentElement.prepend(row);
                        });
                    }
                });
            }
            const stepKey = 'lampyris_mpv_seek_step';
            if (api && !api.getParam('player')?.some(row => row.param.name === stepKey)) {
                api.addParam({
                    component: 'player',
                    param: { name: stepKey, type: 'select', default: '10',
                        values: { 5: '5 с', 10: '10 с', 15: '15 с', 30: '30 с', 60: '60 с' } },
                    field: { name: 'Шаг перемотки кнопками', description: 'Назад и вперёд в mpv' }
                });
            }
            const players = { tvos: 'mpv', infuse: 'Infuse', inner: '#{settings_param_player_inner}' };
            for (const name of ['player', 'player_torrent', 'player_iptv']) {
                const defaultPlayer = name === 'player_iptv' ? 'inner' : 'tvos';
                window.Lampa.Params.select(name, { ...players }, defaultPlayer);
                const saved = storage.get(name, defaultPlayer);
                if (!Object.hasOwn(players, saved)) storage.set(name, defaultPlayer);
            }
        }
        if (window.appready) configurePlayers();
        else window.Lampa.Listener.follow('app', event => {
            if (event.type === 'ready') configurePlayers();
        });
        if (!storage.get('lampyris_tv_configured', false)) {
            if (!storage.get('keyboard_type', '')) storage.set('keyboard_type', 'lampa');
            storage.set('lampyris_tv_configured', true);
        }
    }

    if (window.appready || (window.Lampa && window.Lampa.Storage)) configureLampa();
    else {
        let attempts = 0;
        const timer = setInterval(function () {
            if (window.Lampa && window.Lampa.Storage) {
                clearInterval(timer);
                configureLampa();
            } else if (++attempts >= 40) {
                clearInterval(timer);
            }
        }, 250);
    }
})();
