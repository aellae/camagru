import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField } from './helpers.js';
import { field, formError } from './forms.js';
import { PASSWORD_RULES } from '../core/validate.js';

// errors/values are keyed per form so each form shows only its own messages.
// Lets password managers tie the password prompts to this account. The server ignores the field.
const accountName = (user) => html`<input type="text" name="account_name" value="${user.username}" autocomplete="username" hidden readonly tabindex="-1">`;

export const profilePage = (ctx, user, { errors = {}, values = {} } = {}) => layout({
  ctx, active: 'profile', title: 'Your account',
  body: html`<p class="kicker">Subscriber Services &middot; Your Account</p>
<h1 class="headline">Your Account</h1>
<p class="byline">By the Subscriptions Desk &middot; Kept strictly confidential</p>
<p class="deck">Signed in as ${user.username}. Change your details below.</p>
<p class="account__public"><a href="/u/${user.username}">&rarr; See your public page</a></p>
<div class="stack">
<div class="stack__col">
<form class="card form" action="/profile/username" method="post" novalidate>
<h2>Username</h2>${csrfField(ctx)}${formError(errors.usernameForm)}
${field({ label: 'Username', name: 'username', value: values.username ?? user.username, error: errors.username, autocomplete: 'username', maxlength: 30 })}
<button class="btn btn--small" type="submit">Save username</button>
</form>

<form class="card form" action="/profile/email" method="post" novalidate>
<h2>Email address</h2>${csrfField(ctx)}${accountName(user)}${formError(errors.emailForm)}
<p class="form__note">Current address: <strong>${user.email}</strong>.${user.pending_email ? html` Waiting for you to confirm <strong>${user.pending_email}</strong>.` : ''} A change only takes effect once the new address is confirmed.</p>
${field({ label: 'New email address', name: 'email', type: 'email', value: values.email, error: errors.email, autocomplete: 'email' })}
${field({ label: 'Current password', name: 'email_password', type: 'password', error: errors.email_password, autocomplete: 'current-password', maxlength: 128 })}
<button class="btn btn--small" type="submit">Change email</button>
</form>
</div>
<div class="stack__col">

<form class="card form" action="/profile/password" method="post" novalidate>
<h2>Password</h2>${csrfField(ctx)}${accountName(user)}${formError(errors.passwordForm)}
${field({ label: 'Current password', name: 'current_password', type: 'password', error: errors.current_password, autocomplete: 'current-password', maxlength: 128 })}
${field({ label: 'New password', name: 'new_password', type: 'password', error: errors.new_password, autocomplete: 'new-password', maxlength: 128 })}
<ul class="rules">${PASSWORD_RULES.map((r) => html`<li>${r}</li>`)}</ul>
<button class="btn btn--small btn--primary" type="submit">Change password</button>
</form>

<form class="card form" action="/profile/notifications" method="post">
<h2>Notifications</h2>${csrfField(ctx)}
<label class="check"><input type="checkbox" name="notify" value="1"${user.notify_comments ? ' checked' : ''}> Email me when someone comments on my photographs</label>
<button class="btn btn--small" type="submit">Save preference</button>
</form>
</div>
</div>
<aside class="memo notes"><h3 class="memo__title">Subscriber&rsquo;s Notes</h3><ul><li>Your username appears on every photograph and comment you publish.</li><li>A new email address only takes effect once you confirm it.</li><li>Choose a password you use nowhere else.</li></ul></aside>
<p class="fine-print">Fine print: we never publish your email address. Confirmation and reset links are sent only to the address on file, and each one expires.</p>`,
});
