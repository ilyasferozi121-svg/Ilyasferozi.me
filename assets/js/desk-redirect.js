import { deskPath } from './desk-routes.js?v=navigation-1';

const link = document.getElementById('new-desk');
const next = new URL(link.href);
const path = deskPath(next.pathname + location.search + location.hash);
if (path) {
  link.href = new URL(path, next.origin);
  location.replace(link.href);
}
