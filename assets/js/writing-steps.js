// Keep a single form so changing pages never replaces the draft or its files.
export function writingSteps({ container, steps, onStep }) {
  const progress = document.createElement('nav');
  progress.className = 'writing-progress';
  progress.setAttribute('aria-label', 'Article steps');

  function button(name, label) {
    const control = document.createElement('button');
    control.className = 'writing-' + name;
    control.type = 'button';
    control.textContent = label;
    return control;
  }

  const buttons = steps.map(({ label, panel }, index) => {
    const control = button('step', label);
    const number = document.createElement('span');
    number.textContent = index + 1;
    control.prepend(number);
    panel.id ||= container.id + '-step-' + (index + 1);
    panel.setAttribute('aria-label', label);
    control.setAttribute('aria-controls', panel.id);
    control.setAttribute('aria-label', (index + 1) + ' of ' + steps.length + ', ' + label);
    control.addEventListener('click', () => go(index));
    if (index) progress.append(document.createElement('span'));
    progress.append(control);
    return control;
  });

  const footer = document.createElement('div');
  footer.className = 'writing-footer';
  const back = button('back', 'Back');
  const next = button('next', 'Next');
  const actions = document.createElement('div');
  actions.className = 'writing-actions';
  footer.append(back, actions, next);
  container.prepend(progress);
  container.append(footer);

  let current = 0;
  function go(index, focus = true) {
    if (!steps[index]) return;
    current = index;
    steps.forEach(({ panel }, i) => {
      panel.hidden = i !== index;
      if (i === index) buttons[i].setAttribute('aria-current', 'step');
      else buttons[i].removeAttribute('aria-current');
    });
    back.hidden = index === 0;
    next.hidden = index === steps.length - 1;
    if (!next.hidden) next.setAttribute('aria-label', 'Next, ' + steps[index + 1].label);
    onStep(index);
    if (focus) {
      buttons[index].focus({ preventScroll: true });
      progress.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  back.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  go(0, false);
  return { go, actions, get index() { return current; } };
}
