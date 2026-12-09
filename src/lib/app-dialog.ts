'use client';

// In-app replacement for window.confirm/alert: those are blocked or always false in the Electron shell.
function lang() {
  return typeof document !== 'undefined' && /(^| )finance-lang=id/.test(document.cookie) ? 'id' : 'en';
}

function open(message: string, buttons: { label: string; value: boolean; danger?: boolean }[]): Promise<boolean> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'appDialog';
    const text = document.createElement('p');
    text.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'appDialogActions';
    let result = false;
    for (const button of buttons) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = button.value ? (button.danger ? 'btn danger' : 'btn') : 'btn ghost';
      element.textContent = button.label;
      element.onclick = () => { result = button.value; dialog.close(); };
      actions.append(element);
    }
    dialog.append(text, actions);
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
    (actions.lastElementChild as HTMLButtonElement | null)?.focus();
  });
}

export function appConfirm(message: string, { danger = true, confirmLabel }: { danger?: boolean; confirmLabel?: string } = {}) {
  const id = lang() === 'id';
  return open(message, [
    { label: id ? 'Batal' : 'Cancel', value: false },
    { label: confirmLabel ?? (danger ? (id ? 'Hapus' : 'Delete') : (id ? 'Lanjutkan' : 'Continue')), value: true, danger },
  ]);
}

export function appAlert(message: string) {
  return open(message, [{ label: 'OK', value: true }]).then(() => undefined);
}
