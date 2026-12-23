import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';

function load(fileName, imports = {}) {
  const source = readFileSync(new URL('../src/' + fileName, import.meta.url), 'utf8')
    .replaceAll('import.meta', '({})');
  const { outputText } = ts.transpileModule(source, {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => imports[name], exports);
  return exports;
}

const { builds } = load('data/builds.ts');
const photo = load('lib/photo.ts');
const srcOf = (build) => photo.photoProps(build.feature ?? build.image, '').src;

// Run the hero with just enough of React's hooks, and settle each photo's decode() by hand.
function openHero(start = builds[0]) {
  let build = start;
  let nodes = [];
  let cursor = 0;
  let dirty = false;
  const slots = [];
  const effects = [];
  const decodes = new Map();

  const { HomeHero } = load('components/HomeHero.tsx', {
    react: {
      useState(initial) {
        const i = cursor++;
        slots[i] ??= { value: initial };
        return [slots[i].value, (next) => {
          const value = typeof next === 'function' ? next(slots[i].value) : next;
          dirty ||= value !== slots[i].value;
          slots[i].value = value;
        }];
      },
      useRef: (current) => (slots[cursor++] ??= { current }),
      useEffect(effect, deps) {
        const slot = (slots[cursor++] ??= {});
        if (slot.deps?.every((dep, i) => dep === deps[i])) return;
        slot.deps = deps;
        effects.push(() => {
          slot.cleanup?.();
          slot.cleanup = effect();
        });
      },
    },
    'react/jsx-runtime': jsx,
    'lucide-react': new Proxy({}, { get: () => 'svg' }),
    'react-router-dom': { Link: 'a' },
    '../data/builds': { builds },
    '../lib/photo': photo,
    '../system/KeySampler': { useBoard: () => [build, (next) => { dirty = true; build = next; }] },
  });

  function render() {
    do {
      dirty = false;
      cursor = 0;
      nodes = [];
      const visit = (element) => {
        if (!React.isValidElement(element)) return;
        nodes.push(element);
        React.Children.forEach(element.props.children, visit);
      };
      visit(HomeHero());
      for (const { ref, props } of nodes.filter((node) => node.type === 'img' && node.ref)) {
        ref.current = {
          decode: () => new Promise((resolve, reject) => decodes.set(props.src, { resolve, reject })),
        };
      }
      effects.splice(0).forEach((run) => run());
    } while (dirty);
  }

  const images = () => nodes.filter((node) => node.type === 'img').map((node) => node.props);
  render();
  return {
    requested: () => images().map((image) => image.src).sort(),
    visible: () => images().filter((image) => image.className === 'opacity-100').map((image) => image.src),
    fire(label, event) {
      nodes.find((node) => node.props['aria-label'] === label).props[event]();
      render();
    },
    async settle(target, outcome = 'resolve') {
      decodes.get(srcOf(target))[outcome]();
      await new Promise(setImmediate);
      render();
    },
  };
}

const srcs = (...list) => list.map(srcOf).sort();

test('the first render requests only the active photo', () => {
  assert.ok(builds.length > 1);
  for (const build of builds) {
    const hero = openHero(build);
    assert.deepEqual(hero.requested(), srcs(build));
    assert.deepEqual(hero.visible(), srcs(build));
  }
});

test('switching keeps the current photo up until the next one is ready', async () => {
  const hero = openHero();
  hero.fire(`show ${builds[3].title}`, 'onClick');
  assert.deepEqual(hero.requested(), srcs(builds[0], builds[3]));
  assert.deepEqual(hero.visible(), srcs(builds[0]));
  await hero.settle(builds[3]);
  assert.deepEqual(hero.visible(), srcs(builds[3]));
});

test('a photo that finishes late does not replace a newer choice', async () => {
  const hero = openHero();
  hero.fire(`show ${builds[2].title}`, 'onClick');
  hero.fire(`show ${builds[4].title}`, 'onClick');
  await hero.settle(builds[2]);
  assert.deepEqual(hero.visible(), srcs(builds[0]));
  await hero.settle(builds[4]);
  assert.deepEqual(hero.visible(), srcs(builds[4]));
});

test('a photo that fails to decode does not leave the previous board up', async () => {
  const hero = openHero();
  hero.fire(`show ${builds[1].title}`, 'onClick');
  await hero.settle(builds[1], 'reject');
  assert.deepEqual(hero.visible(), srcs(builds[1]));
});

for (const event of ['onPointerEnter', 'onFocus']) {
  test(`${event} on a control requests the photo it leads to without showing it`, () => {
    for (const [label, target] of [
      ['next build', builds[1]],
      ['previous build', builds.at(-1)],
      [`show ${builds[2].title}`, builds[2]],
    ]) {
      const hero = openHero();
      hero.fire(label, event);
      assert.deepEqual(hero.requested(), srcs(builds[0], target));
      assert.deepEqual(hero.visible(), srcs(builds[0]));
    }
  });
}

test('next and previous also request the photo after the one they show', () => {
  const forward = openHero();
  forward.fire('next build', 'onClick');
  assert.deepEqual(forward.requested(), srcs(builds[0], builds[1], builds[2]));
  const back = openHero();
  back.fire('previous build', 'onClick');
  assert.deepEqual(back.requested(), srcs(builds[0], builds.at(-1), builds.at(-2)));
});
