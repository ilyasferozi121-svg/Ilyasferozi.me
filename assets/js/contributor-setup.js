import { digest, Problem } from './contributor-data.js?v=6';
import { connectGoogle, publicConfig, rulesForOwner, verifyRules } from './contributor-firebase.js?v=6';

// Keep project setup off the public sign-in form. The owner signs in with the
// repository token before any of these controls are shown.
export function setupPanel(desk, work, { node, button, link, run }) {
  work.replaceChildren(node('h2', 'Set up Google sign-in'));
  const directions = node('ol', '', 'desk-steps');
  for (const line of [
    'Create a new Firebase project on the free Spark plan. Choose Add app → Web (</>) and register the app. Leave Firebase Hosting unchecked.',
    'In Authentication → Sign-in method, enable Google, choose a support email and save. Under Settings → Authorized domains, add ilyasferozi.me.',
    'In Firestore Database, create the default database in Standard edition and production mode. Use a dedicated project because the rules below replace existing database rules.',
    'Open Project settings → General → Your apps. Copy the web app’s firebaseConfig block here.'
  ]) directions.append(node('li', line));
  const box = node('textarea');
  box.rows = 7;
  box.spellcheck = false;
  box.autocomplete = 'off';
  const label = node('label', 'Public Firebase web configuration');
  label.append(box);
  work.append(link('Open Firebase Console', 'https://console.firebase.google.com/'), directions, label,
    node('p', 'Use the web configuration only. Never paste a service account file, password or private key.', 'desk-note'));
  let connection;
  const next = button('Check configuration', () => run(async () => {
    const config = publicConfig(box.value);
    connection = await connectGoogle(config);
    box.disabled = next.disabled = true;
    const choose = button('Choose your reviewer Google account', () => run(async () => {
      const identity = await connection.signIn();
      const template = await fetch('/assets/contributor-firestore.rules?v=4', { cache: 'no-store' });
      if (!template.ok) throw new Problem(400, 'Unable to load the rule template.');
      const rules = rulesForOwner(await template.text(), identity.uid);
      const reviewerHash = await digest('reviewer/' + identity.uid);
      choose.disabled = true;
      const text = node('textarea');
      text.readOnly = true;
      text.value = rules;
      text.rows = 8;
      const title = node('label', 'Firestore rules for ' + identity.email);
      title.append(text);
      const copy = button('Copy rules', async () => {
        try { await navigator.clipboard.writeText(rules); copy.textContent = 'Copied'; }
        catch { text.select(); copy.textContent = 'Copy selected text'; }
      });
      const activate = button('Verify rules and enable Google sign-in', () => run(async () => {
        await verifyRules(connection);
        await desk.commit({ path: '_data/contributor_firebase.json',
          text: JSON.stringify({ ...config, reviewerHash }, null, 2) + '\n' });
        activate.disabled = true;
        await connection.close();
        connection = null;
        work.replaceChildren(node('h2', 'Google sign-in configured'),
          node('p', 'GitHub Pages is rebuilding. After deployment, reload this page and continue with your reviewer Google account.'));
        return 'Public web configuration saved to GitHub.';
      }), 'btn');
      work.append(title, copy, node('p', 'Replace the contents of Firestore Database → Rules in your dedicated project with these rules. Select Publish, then return here. Allow a minute for the change to take effect.'),
        link('Open Firestore rules', 'https://console.firebase.google.com/project/' + config.projectId + '/firestore/rules'),
        node('p', 'The next step tests access and commits the public web configuration to the website. No private key is needed.', 'desk-note'), activate);
      title.scrollIntoView({ block: 'center' });
      return 'Publish the rules in Firebase to give this account review access.';
    }), 'btn');
    work.append(choose);
    return 'Sign in with the Google account that will review articles.';
  }), 'btn');
  work.append(next);
  return () => { connection?.close().catch(() => {}); connection = null; };
}
