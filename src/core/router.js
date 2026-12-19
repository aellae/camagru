// Tiny router: patterns like /photos/:id, exact method match, 405 detection.
export class Router {
  routes = [];

  add(method, path, handler) {
    const keys = [];
    const source = path.replace(/:([A-Za-z_]+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
    this.routes.push({ method, re: new RegExp(`^${source}/?$`), keys, handler });
    return this;
  }

  get(path, handler) { return this.add('GET', path, handler); }
  post(path, handler) { return this.add('POST', path, handler); }

  // Returns { handler, params } or { allowed: true } when the path exists for another method.
  match(method, pathname) {
    let pathExists = false;
    for (const route of this.routes) {
      const m = route.re.exec(pathname);
      if (!m) continue;
      if (route.method !== method) { pathExists = true; continue; }
      const params = {};
      route.keys.forEach((key, i) => { params[key] = decodeURIComponent(m[i + 1]); });
      return { handler: route.handler, params };
    }
    return { pathExists };
  }
}
