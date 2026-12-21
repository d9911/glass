const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(relative, dependencies, platform = 'darwin') {
    const module = { exports: {} };
    const filename = path.join(__dirname, '..', relative);
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module, exports: module.exports, process: { platform },
        console: { log() {}, warn() {}, error() {} },
        require(name) {
            if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
            return dependencies[name];
        },
    }, { filename });
    return module.exports;
}
function fixture() {
    const state = { microphone: 'granted', screen: 'denied', keychain: true };
    const opened = [];
    let captures = 0;
    const service = load('src/features/common/services/permissionService.js', {
        electron: {
            systemPreferences: { getMediaAccessStatus: kind => state[kind] },
            shell: { openExternal: async url => opened.push(url) },
            desktopCapturer: { getSources: async () => { captures++; return []; } },
        },
        '../repositories/permission': {
            checkKeychainCompleted: uid => { assert.equal(uid, 'fixture-user'); return state.keychain; },
        },
        './authService': { getCurrentUserId: () => 'fixture-user' },
    });
    return { service, state, opened, captures: () => captures };
}
test('completed acknowledgement never overrides revoked OS permission', async () => {
    const { service, state } = fixture();
    assert.equal(await service.checkPermissionsCompleted(), false);
    state.screen = 'granted';
    assert.equal(await service.checkPermissionsCompleted(), true);
    state.microphone = 'denied';
    assert.equal(await service.checkPermissionsCompleted(), false);
    state.microphone = 'granted'; state.keychain = false;
    assert.equal(await service.checkPermissionsCompleted(), false);
});
test('screen settings opens the actual macOS privacy pane without claiming access was granted', async () => {
    const { service, opened, captures } = fixture();
    assert.equal((await service.openSystemPreferences('screen-recording')).success, true);
    assert.deepEqual(opened, ['x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture']);
    assert.equal(captures(), 1);
    assert.equal(await service.checkPermissionsCompleted(), false);
});
test('unsupported settings sections cannot open arbitrary external URLs', async () => {
    const { service, opened, captures } = fixture();
    assert.equal((await service.openSystemPreferences('https://example.invalid')).success, false);
    assert.equal(opened.length, 0); assert.equal(captures(), 0);
});
test('preload completion channel is registered and returns current permission state', async () => {
    const { service, state } = fixture();
    const handlers = new Map();
    const source = fs.readFileSync(path.join(__dirname, '../src/bridge/featureBridge.js'), 'utf8');
    const module = { exports: {} };
    vm.runInNewContext(source, {
        module, console: { log() {} },
        require(name) {
            if (name === 'electron') return { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }, BrowserWindow: { getAllWindows: () => [] }, app: {} };
            if (name.endsWith('/permissionService')) return service;
            if (name.endsWith('/authService')) return { getCurrentUserId: () => 'fixture-user' };
            return { on() {}, startPeriodicSync() {} };
        },
    });
    module.exports.initialize();
    assert.equal(typeof handlers.get('check-permissions-completed'), 'function');
    assert.equal(await handlers.get('check-permissions-completed')(), false);
    state.screen = 'granted';
    assert.equal(await handlers.get('check-permissions-completed')(), true);
    assert.equal(await handlers.get('check-keychain-completed')(), true);
});
