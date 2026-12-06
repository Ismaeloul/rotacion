// Makes the page behave like an installed app: no dragging pictures or links
// out, and no long-press menu to save images or open links elsewhere. Forms
// keep their usual menu so text can still be pasted and edited.
const editable = 'input, textarea, select, [contenteditable]';

document.addEventListener('dragstart', (event) => {
  if (!event.target.closest?.(editable)) event.preventDefault();
});
document.addEventListener('contextmenu', (event) => {
  if (!event.target.closest?.(editable)) event.preventDefault();
});
