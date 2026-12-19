import { health } from './controllers/home.js';
import { redirect } from './core/http.js';
import * as gallery from './controllers/gallery.js';
import * as auth from './controllers/auth.js';
import * as account from './controllers/account.js';
import { studio } from './controllers/studio.js';
import * as photos from './controllers/photos.js';

export function registerRoutes(router) {
  router.get('/', gallery.home);
  router.get('/u/:username', gallery.member);
  router.get('/gallery/:id', gallery.photo);
  router.post('/gallery/:id/headline', gallery.headline);
  router.post('/gallery/:id/like', gallery.like);
  router.post('/gallery/:id/unlike', gallery.unlike);
  router.post('/gallery/:id/comments', gallery.comment);
  router.post('/gallery/:id/comments/:commentId/delete', gallery.deleteComment);
  router.get('/health', health);

  router.get('/register', auth.registerForm).post('/register', auth.registerSubmit);
  router.get('/confirm/:token', auth.confirm);
  router.get('/login', auth.loginForm).post('/login', auth.loginSubmit);
  router.post('/logout', auth.logout);
  router.get('/resend', auth.resendForm).post('/resend', auth.resendSubmit);
  router.get('/forgot', auth.forgotForm).post('/forgot', auth.forgotSubmit);
  router.get('/reset/:token', auth.resetForm).post('/reset/:token', auth.resetSubmit);

  router.get('/account', (ctx) => redirect(ctx.res, '/profile'));
  router.get('/profile', account.profile);
  router.post('/profile/username', account.changeUsername);
  router.post('/profile/email', account.changeEmail);
  router.post('/profile/password', account.changePassword);
  router.post('/profile/notifications', account.changeNotifications);

  router.get('/studio', studio);
  router.post('/photos', photos.createPhoto);
  router.get('/photos/:name', photos.photoFile);
  router.post('/photos/:id/delete', photos.deletePhoto);
  router.get('/overlays/:name', photos.overlayFile);
}
