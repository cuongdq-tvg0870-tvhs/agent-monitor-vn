/**
 * @file Remembers whether the server has update checks switched off, so surfaces outside the
 * sidebar (the command palette) can hide the matching action.
 */

let disabled = false;

/** Record the `disabled` flag carried by the latest update-status payload. */
export function setUpdateCheckDisabled(value: boolean): void {
  disabled = value;
}

/** True once the server has reported that update checks are off. */
export function isUpdateCheckDisabled(): boolean {
  return disabled;
}
