// Called at document start, before Lampa initializes its settings and plugins.
(function restoreStorage(url, generation, saved) {
    if (location.origin !== new URL(url).origin) return;
    const marker = 'lampyris.storageGeneration';
    const store = window.localStorage;
    if (sessionStorage.getItem(marker) !== generation) {
        for (const [key, value] of Object.entries(saved)) {
            if (store.getItem(key) !== value) store.setItem(key, value);
        }
        sessionStorage.setItem(marker, generation);
    }

    let previous;
    function save() {
        const snapshot = Object.create(null);
        for (let i = 0; i < store.length; ++i) {
            const key = store.key(i);
            snapshot[key] = store.getItem(key);
        }
        const json = JSON.stringify(snapshot);
        if (previous === json) return;
        window.webkit.messageHandlers.lampyrisPreferences.postMessage({generation, snapshot});
        previous = json;
    }
    let pending = false;
    function changed() {
        if (pending) return;
        pending = true;
        queueMicrotask(() => { pending = false; save(); });
    }
    for (const name of ['setItem', 'removeItem', 'clear']) {
        const original = Storage.prototype[name];
        Storage.prototype[name] = function (...args) {
            const result = original.apply(this, args);
            if (this === store) changed();
            return result;
        };
    }
    save();
    window.lampyrisFlushStorage = save;
    addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', save);
    // Named-property assignments bypass Storage.prototype.setItem.
    setInterval(save, 2000);
})
