import { html } from '../core/view.js';
import { layout } from './layout.js';
import { csrfField } from './helpers.js';
import { field, formError } from './forms.js';
import { PASSWORD_RULES } from '../core/validate.js';

const rules = html`<ul class="rules">${PASSWORD_RULES.map((r) => html`<li>${r}</li>`)}</ul>`;

const why = html`<aside class="entrance__ad" aria-label="Why subscribe"><div class="memo memo--ad"><p>Why Subscribe?</p><p class="big">Free forever</p><p>Take photographs, applaud, write to the editor.</p><ul><li>&#10086; Cat ears, top hats &amp; moustaches</li><li>&#10086; Your own page in the paper</li><li>&#10086; A vote for the finest plates</li></ul></div></aside>`;

export const registerPage = (ctx, { values = {}, errors = {} } = {}) => layout({
  ctx, active: 'register', title: 'Subscribe',
  body: html`<p class="kicker">Classified &middot; Subscriptions</p>
<h1 class="headline">Subscribe to the Advertiser</h1>
<p class="byline">By our Circulation Desk &middot; Filed this morning</p>
<p class="deck">One account, one email address, one very fine username. We send a confirmation link before the account opens.</p>
<div class="entrance">
<form class="form form--join" action="/register" method="post" novalidate>
<h2>Subscription form</h2>
${csrfField(ctx)}${formError(errors.form)}
${field({ label: 'Username', name: 'username', value: values.username, error: errors.username, autocomplete: 'username', maxlength: 30, live: 'username', hint: '3 to 30 letters, numbers or underscores.' })}
${field({ label: 'Email address', name: 'email', type: 'email', value: values.email, error: errors.email, autocomplete: 'email', live: 'email' })}
${field({ label: 'Password', name: 'password', type: 'password', error: errors.password, autocomplete: 'new-password', maxlength: 128 })}
${rules}
<button class="btn btn--primary" type="submit">Create account</button>
<p class="form__alt">Already a subscriber? <a href="/login">Sign in</a></p>
</form>
${why}
</div>`,
});

export const checkInboxPage = (ctx) => layout({
  ctx, title: 'Check your inbox',
  body: html`<p class="kicker">Special Delivery</p>
<h1 class="headline">Check Your Inbox</h1>
<p class="deck">If that address can open an account, a message is on its way. Open the link inside within 24 hours to activate it.</p>
<div class="memo next"><h2 class="memo__title">What happens next</h2><ol><li>Open the message from the Advertiser.</li><li>Press the confirmation link inside it, within 24 hours.</li><li>Come back and sign in.</li></ol></div>
<p><a class="btn" href="/login">Back to sign in</a></p>
<p class="fine-print">Nothing in the post? Look in the spam folder, where the best letters sometimes end up.</p>`,
});

export const loginPage = (ctx, { values = {}, error = null, unverified = false } = {}) => layout({
  ctx, active: 'login', title: 'Sign in',
  body: html`<p class="kicker">Subscribers&rsquo; Notice</p>
<h1 class="headline">Subscribers, Sign In</h1>
<p class="byline">By our Staff Correspondent</p>
<p class="deck">Sign in to take photographs, applaud and write to the editor.</p>
<div class="entrance">
<form class="form" action="/login" method="post" novalidate>
<h2>Members&rsquo; entrance</h2>
${csrfField(ctx)}${formError(error)}
${unverified ? html`<p class="notice notice--error">This account is not confirmed yet. <a href="/resend">Send the confirmation link again.</a></p>` : ''}
${field({ label: 'Username', name: 'username', value: values.username, autocomplete: 'username', maxlength: 30 })}
${field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password', maxlength: 128 })}
<button class="btn btn--primary" type="submit">Sign in</button>
<p class="form__alt"><a href="/forgot">Forgot your password?</a> &middot; <a href="/register">Create an account</a></p>
</form>
${why}
</div>`,
});

export const resendPage = (ctx, { values = {}, error = null } = {}) => layout({
  ctx, title: 'Confirm your account',
  body: html`<p class="kicker">Public Notice</p>
<h1 class="headline">Confirm Your Account</h1>
<p class="deck">Enter your email address and we will send the confirmation link again.</p>
<form class="card form" action="/resend" method="post" novalidate>
${csrfField(ctx)}
${field({ label: 'Email address', name: 'email', type: 'email', value: values.email, error, autocomplete: 'email' })}
<button class="btn btn--primary" type="submit">Send the link</button>
</form>`,
});

export const forgotPage = (ctx, { values = {}, error = null } = {}) => layout({
  ctx, title: 'Forgot password',
  body: html`<p class="kicker">Lost &amp; Found</p>
<h1 class="headline">Forgot Your Password?</h1>
<p class="deck">Enter your email address. If it belongs to an account, we send a link to choose a new password.</p>
<form class="card form" action="/forgot" method="post" novalidate>
${csrfField(ctx)}
${field({ label: 'Email address', name: 'email', type: 'email', value: values.email, error, autocomplete: 'email' })}
<button class="btn btn--primary" type="submit">Send the link</button>
</form>`,
});

export const forgotSentPage = (ctx) => layout({
  ctx, title: 'Check your inbox',
  body: html`<p class="kicker">Special Delivery</p>
<h1 class="headline">Check Your Inbox</h1>
<p class="deck">If that address belongs to an account, a message is on its way. The link works once and expires in one hour.</p>
<div class="memo next"><h2 class="memo__title">What happens next</h2><ol><li>Open the message from the Advertiser.</li><li>Press the link inside it. It works once and expires in one hour.</li><li>Choose a new password and sign in.</li></ol></div>
<p><a class="btn" href="/login">Back to sign in</a></p>
<p class="fine-print">Nothing in the post? Look in the spam folder.</p>`,
});

export const resetPage = (ctx, { token, error = null } = {}) => layout({
  ctx, title: 'Choose a new password',
  body: html`<p class="kicker">Security Bulletin</p>
<h1 class="headline">Choose a New Password</h1>
<form class="card form" action="/reset/${token}" method="post" novalidate>
${csrfField(ctx)}
${field({ label: 'New password', name: 'password', type: 'password', error, autocomplete: 'new-password', maxlength: 128 })}
${rules}
${field({ label: 'Repeat the password', name: 'password2', type: 'password', autocomplete: 'new-password', maxlength: 128 })}
<button class="btn btn--primary" type="submit">Save password</button>
</form>`,
});

export const resetInvalidPage = (ctx) => layout({
  ctx, title: 'Link expired',
  body: html`<p class="kicker">Late Edition</p>
<h1 class="headline">Link Expired</h1>
<p class="deck">That reset link is invalid or has already been used.</p>
<p><a href="/forgot">Request a new link</a></p>`,
});
