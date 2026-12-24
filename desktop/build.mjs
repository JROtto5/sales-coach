import { packager } from '@electron/packager'
for (const arch of ['arm64', 'x64']) await packager({
  dir: '.', out: 'out', overwrite: true, platform: 'darwin', arch, name: 'Sales Coach', appBundleId: 'com.jrotto5.salescoach', icon: 'icon.icns', prune: true, ignore: [/^\/out/, /^\/(build|smoke)\.mjs$/, /^\/icon/, /\.wav$/, /\.png$/],
  extendInfo: { NSMicrophoneUsageDescription: 'Sales Coach writes down what you say on your calls.', NSAudioCaptureUsageDescription: 'Sales Coach can also hear the other person when the call plays on this Mac.' },
})
