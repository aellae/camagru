import { html } from '../core/view.js';
import { csrfToken } from '../core/csrf.js';

// Hidden field that every POST form must contain.
export const csrfField = (ctx) => html`<input type="hidden" name="_csrf" value="${csrfToken(ctx)}">`;
