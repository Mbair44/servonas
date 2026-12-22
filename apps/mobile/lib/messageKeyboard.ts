/** Focus the native field on a touch, while preserving the pending-send lock. */
export function focusMessageInput(
  input: {isFocused: () => boolean; focus: () => void} | null,
  editable: boolean,
) {
  if (editable && input && !input.isFocused()) input.focus();
}
