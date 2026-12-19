// Feed the same public entry points as the SDK checker to Monaco's in-memory TS host.
import config from '../../tsconfig.sdk.json'
const sdk = import.meta.glob<string>(
  ['../sdk/{api,linux,fs-client,fs,process,renderer}.ts', '../sdk/ui.tsx', '../sdk/public/**/*.d.ts'],
  { eager: true, query: '?raw', import: 'default' },
)
const preact = import.meta.glob<string>(
  [
    '../../node_modules/preact/src/{index,jsx,dom}.d.ts',
    '../../node_modules/preact/{hooks,jsx-runtime}/src/index.d.ts',
  ],
  { eager: true, query: '?raw', import: 'default' },
)
export const typings = [
  ...Object.entries(sdk).map(([name, content]) => ({
    filePath: name.replace('../sdk/', '/sdk/'),
    content,
  })),
  ...Object.entries(preact).map(([name, content]) => ({
    filePath: name.replace('../../node_modules/', '/'),
    content,
  })),
]
export const paths: Record<string, string[]> = {
  ...Object.fromEntries(
    Object.entries(config.compilerOptions.paths).map(([name, files]) => [
      name,
      files.map((file) => file.replace('./src/', '')),
    ]),
  ),
  preact: ['preact/src/index.d.ts'],
  'preact/*': ['preact/*/src/index.d.ts'],
}
