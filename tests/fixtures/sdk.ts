// Compiled only by tsconfig.sdk.json. These calls must type-check without the shell.
import { app } from 'std:main'
import { openFile } from 'app:files'
import { open } from 'app:editor'
import { notify } from 'app:panel'
import { approve } from 'app:dialogs'
import { list } from 'app:dock'
import { pause } from 'app:music'

const notice: Promise<void> = notify('Ready')
const pins: string[] = await list()
const path = await openFile({ extensions: ['md'] })
if (path && (await approve(path))) await open(path)
await pause()

// @ts-expect-error No host bindings in the isolated main.
import { desktop } from 'std:main'
// @ts-expect-error The main lifetime signal is local to trusted controllers.
app.signal
// @ts-expect-error Window manager internals cannot be imported in an iframe.
import { manage } from 'std:windows'
// @ts-expect-error Settings has no exposed methods.
import { prefs } from 'app:settings'
// @ts-expect-error Only the three manifest methods are exposed.
import { changePins } from 'app:dock'
// @ts-expect-error Callback functions cannot cross the bridge.
openFile({ filter: () => true })
// @ts-expect-error An isolated caller cannot pass editor window options.
open(path!, { spawn: true })
