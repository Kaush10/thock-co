import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock, test } from 'node:test';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';

// Compile once, then inject per-test hooks and router spies without a browser.
function compile(fileName) {
  const source = readFileSync(new URL('../src/' + fileName, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const run = new Function('require', 'exports', outputText);
  return (imports = {}) => {
    const exports = {};
    run((name) => name === 'react/jsx-runtime' ? jsx : imports[name], exports);
    return exports;
  };
}

const loadNavbar = compile('components/Navbar.tsx');
const toggle = compile('components/HamburgerToggle.tsx')({ react: { default: React } });
const wipe = compile('context/PageWipeContext.tsx')({
  '../lib/motion': { prefersReducedMotion: () => true },
});
const config = compile('config/siteConfig.ts')();

function setup() {
  const focus = mock.fn();
  const navigate = mock.fn();
  const location = { pathname: '/' };
  const ref = { current: null };
  let open = false;
  let previousPath;
  const { Navbar } = loadNavbar({
    react: {
      useState: () => [open, (next) => { open = typeof next === 'function' ? next(open) : next; }],
      useRef: () => ref,
      useId: () => 'test-menu',
      useEffect(effect, deps) {
        if (deps.length && deps[0] !== previousPath) {
          previousPath = deps[0];
          effect();
        }
      },
    },
    'react-router-dom': { Link: 'a', useLocation: () => location, useNavigate: () => navigate },
    '../context/PageWipeContext': wipe,
    '../config/siteConfig': config,
    './HamburgerToggle': toggle,
    './VolumeControl': { VolumeControl: () => null },
  });

  // Keep ancestry for key bubbling and document order for native Tab stops.
  function render() {
    const nodes = [];
    function visit(element, parent) {
      if (!React.isValidElement(element)) return;
      const { type, props } = element;
      if (type === toggle.HamburgerToggle) return visit(type.render(props, element.ref), parent);
      if (type === 'button' && element.ref) element.ref.current = { focus };
      const node = { type, props, parent };
      nodes.push(node);
      React.Children.forEach(props.children, (child) => visit(child, node));
    }
    visit(Navbar({ isDark: true }));
    return nodes;
  }

  function keyDown(node, key, defaultPrevented = false) {
    const event = { key, defaultPrevented, preventDefault: mock.fn() };
    for (; node; node = node.parent) node.props.onKeyDown?.(event);
    return event;
  }

  const button = () => render().find((node) => node.type === 'button');
  const activate = () => button().props.onClick();
  const link = () => render().findLast((node) => node.props.to === '/builds');
  return { render, button, activate, link, keyDown, focus, navigate, location };
}

test('toggle activation exposes the panel after the button in native Tab order', () => {
  const menu = setup();
  assert.equal(menu.button().props.type, 'button');
  assert.equal(menu.button().props['aria-expanded'], false);
  menu.activate();
  const nodes = menu.render();
  const button = nodes.find((node) => node.type === 'button');
  assert.equal(button.props['aria-expanded'], true);
  const id = button.props['aria-controls'];
  assert.ok(id);
  const panel = nodes.find((node) => node.props.id === id);
  assert.ok(nodes.indexOf(panel) > nodes.indexOf(button));
  const stops = nodes.slice(nodes.indexOf(button)).filter(({ type }) => type === 'button' || type === 'a');
  assert.deepEqual(stops.map(({ props }) => props.to ?? props.href ?? props.type),
    ['button', '/builds', '/about', '/commissions', config.instagramUrl, config.emailUrl]);
  for (const stop of stops) {
    assert.equal(stop.props.tabIndex, undefined);
    assert.equal(menu.keyDown(stop, 'Tab').preventDefault.mock.callCount(), 0);
  }
  assert.equal(menu.button().props['aria-expanded'], true);
  menu.activate();
  assert.equal(menu.button().props['aria-expanded'], false);
  assert.equal(menu.render().some((node) => node.props.id === id), false);
  assert.equal(menu.focus.mock.callCount(), 0);
});

for (const target of ['link', 'button']) {
  test(`Escape from the ${target} closes the menu and focuses the toggle once`, () => {
    const menu = setup();
    menu.activate();
    menu.keyDown(menu[target](), 'Escape');
    assert.equal(menu.button().props['aria-expanded'], false);
    assert.equal(menu.focus.mock.callCount(), 1);
    menu.keyDown(menu.button(), 'Escape');
    assert.equal(menu.focus.mock.callCount(), 1);
    assert.equal(menu.navigate.mock.callCount(), 0);
  });
}

test('handled Escape, unrelated keys and Escape on the brand link leave the menu alone', () => {
  const menu = setup();
  menu.activate();
  menu.keyDown(menu.link(), 'Escape', true);
  menu.keyDown(menu.link(), 'ArrowDown');
  menu.keyDown(menu.render().find((node) => node.props.to === '/'), 'Escape');
  assert.equal(menu.button().props['aria-expanded'], true);
  assert.equal(menu.focus.mock.callCount(), 0);
  assert.equal(menu.navigate.mock.callCount(), 0);
});

test('ordinary navigation closes the menu without restoring focus', () => {
  const menu = setup();
  menu.activate();
  const preventDefault = mock.fn();
  menu.link().props.onClick({ button: 0, preventDefault });
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.deepEqual(menu.navigate.mock.calls.map((call) => call.arguments), [['/builds']]);
  assert.equal(menu.button().props['aria-expanded'], false);
  assert.equal(menu.focus.mock.callCount(), 0);
});

test('a route change closes the menu without moving focus', () => {
  const menu = setup();
  menu.activate();
  menu.location.pathname = '/about';
  menu.render();
  assert.equal(menu.button().props['aria-expanded'], false);
  assert.equal(menu.focus.mock.callCount(), 0);
});

test('modified and already handled clicks preserve native behavior and focus', () => {
  const menu = setup();
  menu.activate();
  const preventDefault = mock.fn();
  for (const modifier of [
    { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true },
    { button: 1 }, { button: 2 }, { defaultPrevented: true },
  ]) {
    menu.link().props.onClick({ button: 0, preventDefault, ...modifier });
    assert.equal(menu.button().props['aria-expanded'], true);
  }
  assert.equal(preventDefault.mock.callCount(), 0);
  assert.equal(menu.navigate.mock.callCount(), 0);
  assert.equal(menu.focus.mock.callCount(), 0);
});
