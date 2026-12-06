import { field } from './dom.js';
export function showNotice(message, isError = false) {
  const node = field('notice');
  node.textContent = message;
  node.classList.toggle('error', isError);
}
export function handle(action) {
  return async event => {
    try { await action(event); }
    catch (error) { showNotice(error.message, true); }
  };
}
