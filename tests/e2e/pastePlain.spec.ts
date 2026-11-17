/**
 * ⇧⌘V pastes as plain text, as in Chrome/Vivaldi (Electron's own Paste and Match Style is only ⌥⇧⌘V). Checks the
 * Edit menu wiring only; the paste itself is Electron's role, and tests never touch the real system clipboard.
 */
import { expect, test } from '@playwright/test'
import { freshUserData, launchLumen } from './helpers/launch'

test('Edit menu: Shift+Cmd+V (and the old Alt+Shift+Cmd+V) paste and match style', async () => {
  const app = await launchLumen({ userData: freshUserData('lumen-pasteplain-') })
  try {
    const items = await app.evaluate(({ Menu }) => {
      const edit = Menu.getApplicationMenu()!.items.find((i) => i.label === 'Edit')!
      return edit.submenu!.items.filter((i) => i.role?.toLowerCase() === 'pasteandmatchstyle').map((i) => ({ acc: String(i.accelerator), visible: i.visible }))
    })
    expect(items).toContainEqual({ acc: 'Shift+CmdOrCtrl+V', visible: true })
    expect(items).toContainEqual({ acc: 'Alt+Shift+CmdOrCtrl+V', visible: false })
  } finally {
    await app.close()
  }
})
