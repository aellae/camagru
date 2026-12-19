import { html, raw } from '../core/view.js';

// One labelled input with an optional hint and error, wired for screen readers.
export function field({ label, name, type = 'text', value = '', error = null, autocomplete = 'off', hint = null, maxlength = 254, live = null }) {
  const id = `f-${name}`;
  const described = [hint && !error && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return html`<div class="field${error ? ' field--error' : ''}">
<label for="${id}">${label}</label>
<input id="${id}" name="${name}" type="${type}" value="${type === 'password' ? '' : value}" autocomplete="${autocomplete}" maxlength="${maxlength}" required${live ? raw(` data-live="${live}"`) : ''}${error ? raw(' aria-invalid="true"') : ''}${described ? raw(` aria-describedby="${described}"`) : ''}>
${hint && !error ? html`<p class="field__hint" id="${id}-hint">${hint}</p>` : ''}
${error ? html`<p class="field__error" id="${id}-error">${error}</p>` : ''}
</div>`;
}

export const formError = (message) => (message ? html`<p class="notice notice--error" role="alert">${message}</p>` : '');
