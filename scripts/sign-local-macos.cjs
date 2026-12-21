// Local development signature only. No personal certificate, notarization or upload.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
if (process.platform !== 'darwin') {
    console.error('Local macOS signing must run on macOS.');
    process.exit(1);
}
const root = path.join(__dirname, '..');
const { signAsync } = require(require.resolve('@electron/osx-sign', {
    paths: [require.resolve('app-builder-lib')],
}));
const app = path.join(root, 'dist/mac-arm64/Glass.app');
signAsync({
    app,
    identity: '-',
    identityValidation: false,
    platform: 'darwin',
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    optionsForFile: () => ({
        entitlements: path.join(root, 'entitlements.plist'),
        hardenedRuntime: true,
        timestamp: 'none',
    }),
}).then(() => {
    const result = spawnSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Local signature verification failed');
    console.log(`Local ad-hoc app: ${app}`);
}).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
