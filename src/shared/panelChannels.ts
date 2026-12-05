/**
 * Panel frame renderer ⇄ main channel names, dependency-free so the UI preload bundles them
 * without sharing a chunk with the media preload.
 */
export const PANEL_INVOKE_CHANNELS = [
  'panel:state',
  'panel:select',
  'panel:add',
  'panel:addMusic',
  'panel:rename',
  'panel:remove',
  'panel:reorder',
  'panel:openForm',
  'panel:closeForm',
  'panel:contextMenu',
  'panel:resize',
  'panel:pill',
  'panel:setSize',
  'panel:readLaterOpen',
  'panel:readLaterRemove',
  'panel:noteSave',
  'panel:noteOpen',
  'panel:noteDelete',
  'panel:claudeSendPage',
  'panel:notesView',
  'panel:myNoteNew',
  'panel:myNoteOpen',
  'panel:myNoteSave',
  'panel:myNoteDelete',
  'panel:myNotesQuery',
  'panel:reload',
  'panel:nav',
  'panel:close',
  'panel:historyQuery',
  'panel:historyOpen',
] as const
export const PANEL_EVENT_CHANNELS = ['panel:state'] as const
