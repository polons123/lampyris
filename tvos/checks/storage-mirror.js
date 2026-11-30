const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(require.resolve('../StorageMirror.js'), 'utf8');
let saved = {};
function launch(origin, initial, generation) {
    class Storage {
        constructor(data) { this.data = new Map(Object.entries(data)); }
        get length() { return this.data.size; }
        getItem(k) { return this.data.get(k) ?? null; }
        setItem(k, v) { this.data.set(k, String(v)); }
        removeItem(k) { this.data.delete(k); }
        clear() { this.data.clear(); }
        key(i) { return [...this.data.keys()][i]; }
    }
    const store = new Storage(initial);
    const env = {Storage, localStorage: store, sessionStorage: new Storage({}), location: {origin},
        document: {addEventListener() {}}, queueMicrotask, setInterval() {}, addEventListener() {}, URL,
        webkit: {messageHandlers: {lampyrisPreferences: {postMessage({snapshot}) { saved = {...snapshot}; }}}}};
    env.window = env;
    vm.runInNewContext(source, env)('https://example.test', generation, saved);
    return store;
}
(async () => {
    const first = launch('https://example.test', {language:'ru'}, 'a');
    first.setItem('plugin_config', 'x'.repeat(1024));
    first.setItem('keyboard_type', 'system');
    first.removeItem('language');
    await Promise.resolve();
    const second = launch('https://example.test', {keyboard_type:'default'}, 'b');
    assert.equal(second.getItem('keyboard_type'), 'system');
    assert.equal(second.getItem('plugin_config').length, 1024);
    assert.equal(second.getItem('language'), null);
    assert.equal(launch('https://other.test', {}, 'c').length, 0);
    second.clear();
    await Promise.resolve();
    assert.deepEqual(saved, {});
    console.log('Storage mirror cold start, isolation, long values and removal passed');
})();
