# fast-copy

<img src="https://img.shields.io/badge/build-passing-brightgreen.svg"/>
<img src="https://img.shields.io/badge/coverage-100%25-brightgreen.svg"/>
<img src="https://img.shields.io/badge/license-MIT-blue.svg"/>

A [blazing fast](#benchmarks) deep object copier

## Table of contents

- [fast-copy](#fast-copy)
  - [Table of contents](#table-of-contents)
  - [Usage](#usage)
  - [API](#api)
    - [`copy`](#copy)
    - [`copyStrict`](#copystrict)
    - [`createCopier`](#createcopier)
      - [`createCache`](#createcache)
      - [`maxDepth`](#maxdepth)
      - [`methods`](#methods)
        - [Copier state](#copier-state)
          - [`cache`](#cache)
          - [`copier`](#copier)
          - [`Constructor` / `prototype`](#constructor--prototype)
      - [`strict`](#strict)
  - [Types supported](#types-supported)
  - [Aspects of default copiers](#aspects-of-default-copiers)
    - [Error references are copied directly, instead of creating a new `*Error` object](#error-references-are-copied-directly-instead-of-creating-a-new-error-object)
    - [The constructor of the original object is used, instead of using known globals](#the-constructor-of-the-original-object-is-used-instead-of-using-known-globals)
    - [Sparse arrays are copied densely, unless using `copyStrict`](#sparse-arrays-are-copied-densely-unless-using-copystrict)
    - [Properties are copied as a snapshot of their values, unless using `copyStrict`](#properties-are-copied-as-a-snapshot-of-their-values-unless-using-copystrict)
    - [References are shared when circular references are possible](#references-are-shared-when-circular-references-are-possible)
    - [Typed arrays copy only the memory they view](#typed-arrays-copy-only-the-memory-they-view)
  - [Benchmarks](#benchmarks)
    - [Simple objects](#simple-objects)
    - [Complex objects](#complex-objects)
    - [Big data](#big-data)
    - [Circular objects](#circular-objects)
    - [Special objects](#special-objects)

## Usage

```js
import { copy } from 'fast-copy';
import { deepEqual } from 'fast-equals';

const object = {
  array: [123, { deep: 'value' }],
  map: new Map([
    ['foo', {}],
    [{ bar: 'baz' }, 'quz'],
  ]),
};

const copiedObject = copy(object);

console.log(copiedObject === object); // false
console.log(deepEqual(copiedObject, object)); // true
```

## API

### `copy`

Deeply copy the object passed.

```js
import { copy } from 'fast-copy';

const copied = copy({ foo: 'bar' });
```

### `copyStrict`

Deeply copy the object passed, but with additional strictness when replicating the original object:

- Properties retain their original property descriptor
- Non-enumerable keys are copied
- Non-standard properties (e.g., keys on arrays / dates / maps / sets) are copied
- Holes in sparse arrays are preserved

```js
import { copyStrict } from 'fast-copy';

const object = { foo: 'bar' };
Object.defineProperty(object, 'bar', {
  enumerable: false,
  value: 'baz',
});

const copied = copyStrict(object);
```

**NOTE**: This method is significantly slower than [`copy`](#copy), so it is recommended to only use this when you have
specific use-cases that require it.

### `createCopier`

Create a custom copier based on the type-specific method overrides passed, as well as configuration options for how
copies should be performed. This is useful if you want to squeeze out maximum performance, or perform something other
than a standard deep copy.

```js
import { createCopier } from 'fast-copy';

const copyShallowStrict = createCopier({
  createCache: () => new Map(),
  maxDepth: 32,
  methods: {
    array: (array) => [...array],
    map: (map) => new Map(map.entries()),
    object: (object) => ({ ...object }),
    set: (set) => new Set(set.values()),
  },
  strict: true,
});
```

#### `createCache`

Method that creates the internal [`cache`](#cache) in the [Copier state](#copier-state). Defaults to creating a new
`WeakMap` instance.

#### `maxDepth`

The maximum number of nested objects traversed before a `MaxDepthExceededError` is thrown. Defaults to `1000`.

Because copying is recursive, a value nested more deeply than the JavaScript engine's call stack allows will exhaust the
stack. The default limit sits below that threshold, so deeply-nested values fail with a descriptive, catchable error
instead of a raw `RangeError`:

```js
import { copy, MaxDepthExceededError } from 'fast-copy';

try {
  copy(untrustedPayload);
} catch (error) {
  if (error instanceof MaxDepthExceededError) {
    // `error.maxDepth` is the limit that was exceeded
  }
}
```

`MaxDepthExceededError` extends `RangeError`, so existing handling of the native stack-exhaustion error continues to
work.

The limit is configured when the copier is created, so [`copy`](#copy) and [`copyStrict`](#copystrict) always use the
default. If you copy values that are legitimately nested more deeply, create a copier with the limit you need and use it
in their place; pass `Infinity` to remove the limit entirely, in which case sufficiently-deep values will again throw a
native `RangeError`.

```js
import { createCopier } from 'fast-copy';

export const copy = createCopier({ maxDepth: 5000 });
export const copyStrict = createCopier({ maxDepth: 5000, strict: true });
```

The default of `1000` assumes the stack available to a standard Node.js or browser main thread, where the native limit
falls somewhere between roughly 1,800 and 4,000 levels depending on the copier used and the JIT's state. Environments
configured with a smaller stack, such as a worker started with a reduced `stackSizeMb`, can exhaust it sooner, so lower
the limit to suit the environment if you copy deeply-nested values in one.

```js
const copyInWorker = createCopier({ maxDepth: 250 });
```

The failure when the limit is set too high for the environment is the same native `RangeError` thrown prior to this
option existing, so too high a limit is never worse than having none.

**NOTE**: The depth counts nested objects only, including the buffer viewed by a `DataView`. Primitives and values
already present in the [`cache`](#cache) (circular references) do not contribute to it.

#### `methods`

Methods used for copying specific object types. A list of the methods and which object types they handle:

- `array` => `Array`
- `arrayBuffer` => `ArrayBuffer`, `SharedArrayBuffer`, `Float16Array`, `Float32Array`, `Float64Array`, `Int8Array`,
  `Int16Array`, `Int32Array`, `Uint8Array`, `Uint8ClampedArray`, `Uint16Array`, `Uint32Array`, `BigInt64Array`,
  `BigUint64Array`
- `blob` => `Blob`
- `dataView` => `DataView` (the buffer it views is copied with the `arrayBuffer` method)
- `date` => `Date`
- `error` => `Error`, `AggregateError`, `EvalError`, `RangeError`, `ReferenceError`, `SyntaxError`, `TypeError`,
  `URIError`
- `map` => `Map`
- `object` => `Object`, or any custom constructor
- `regExp` => `RegExp`
- `set` => `Set`

Each method has the following contract:

```js
type InternalCopier<Value> = (value: Value, state: State) => Value;

interface Cache {
  has: (value: any) => boolean;
  set: (key: any, value: any) => void;
  get: (key: any) => any;
}

interface State {
  Constructor: any;
  cache: Cache;
  copier: InternalCopier<any>;
  depth: number;
  prototype: any;
}
```

##### Copier state

###### `cache`

If you want to maintain circular reference handling, then you'll need the methods to handle cache population for future
lookups:

```js
function shallowlyCloneArray<Value extends any[]>(
  value: Value,
  state: State
): Value {
  const clone = [...value];

  state.cache.set(value, clone);

  return clone;
}
```

###### `copier`

`copier` is provided for recursive calls with deeply-nested objects.

```js
function deeplyCloneArray<Value extends any[]>(
  value: Value,
  state: State
): Value {
  const clone = [];

  state.cache.set(value, clone);

  value.forEach((item) => clone.push(state.copier(item, state)));

  return clone;
}
```

Note above I am using `forEach` instead of a simple `map`. This is because it is highly recommended to store the clone
in [`cache`](#cache) eagerly when deeply copying, so that nested circular references are handled correctly.

###### `Constructor` / `prototype`

`Constructor` and `prototype` describe the object currently being copied, including standard objects and arrays. They
are reassigned for each recursive call to `state.copier`, so read them before copying nested values. These properties
are useful for custom subclasses of globals, or maintaining custom prototypes of objects.

```js
function deeplyCloneSubclassArray<Value extends CustomArray>(
  value: Value,
  state: State
): Value {
  const clone = new state.Constructor();

  state.cache.set(value, clone);

  value.forEach((item) => clone.push(state.copier(item, state)));

  return clone;
}

function deeplyCloneCustomObject<Value extends CustomObject>(
  value: Value,
  state: State
): Value {
  const clone = Object.create(state.prototype);

  state.cache.set(value, clone);

  Object.entries(value).forEach(([k, v]) => (clone[k] = state.copier(v, state)));

  return clone;
}
```

#### `strict`

Enforces strict copying of properties, which includes properties that are not standard for that object. An example would
be a named key on an array.

**NOTE**: This creates a copier that is significantly slower than "loose" mode, so it is recommended to only use this
when you have specific use-cases that require it.

## Types supported

The following object types are deeply cloned when they are either properties on the object passed, or the object itself:

- `Array`
- `ArrayBuffer`
- `BigInt` primitive wrappers (e.g., `Object(1n)`)
- `Boolean` primitive wrappers (e.g., `new Boolean(true)`)
- `Blob`
- `Buffer`
- `DataView`
- `Date`
- `Float16Array` (where supported by the runtime)
- `Float32Array`
- `Float64Array`
- `Int8Array`
- `Int16Array`
- `Int32Array`
- `Map`
- `Number` primitive wrappers (e.g., `new Number(123)`)
- `Object`
- `RegExp`
- `Set`
- `SharedArrayBuffer`
- `String` primitive wrappers (e.g., `new String('foo')`)
- `Symbol` primitive wrappers (e.g., `Object(Symbol('foo'))`)
- `Uint8Array`
- `Uint8ClampedArray`
- `Uint16Array`
- `Uint32Array`
- `React` components
- Custom constructors

The following object types are copied directly, as they are either primitives, cannot be cloned, or the common use-case
implementation does not expect cloning:

- `AsyncFunction`
- `AsyncGenerator`
- `Boolean` primitives
- `Error`
- `Function`
- `Generator`
- `GeneratorFunction`
- `Number` primitives
- `Null`
- `Promise`
- `String` primitives
- `Symbol`
- `Undefined`
- `WeakMap`
- `WeakSet`

Circular objects are supported out of the box. By default, the cache used to track values already copied is a `WeakMap`,
which can be replaced with any object satisfying the same `has` / `get` / `set` contract via
[`createCache`](#createcache). The benchmarks quoted below are based on the default.

## Aspects of default copiers

Inherently, what is considered a valid copy is subjective because of different requirements and use-cases. For this
library, some decisions were explicitly made for the default copiers of specific object types, and those decisions are
detailed below. If your use-cases require different handling, you can always create your own custom copier with
[`createCopier`](#createcopier).

### Error references are copied directly, instead of creating a new `*Error` object

While it would be relatively trivial to copy over the message and stack to a new object of the same `Error` subclass, it
is a common practice to "override" the message or stack, and copies would not retain this mutation. As such, the
original reference is copied.

### The constructor of the original object is used, instead of using known globals

Starting in ES2015, native globals can be subclassed like any custom class. When copying, we explicitly reuse the
constructor of the original object. However, the expectation is that these subclasses would have the same constructor
signature as their native base class. This is a common community practice, but there is the possibility of inaccuracy if
the contract differs.

### Sparse arrays are copied densely, unless using `copyStrict`

For performance, [`copy`](#copy) copies every index up to `length`, so holes in sparse arrays become explicit
`undefined` values (e.g., `copy([, 1])` has the key `0`). [`copyStrict`](#copystrict) preserves holes.

### Properties are copied as a snapshot of their values, unless using `copyStrict`

[`copy`](#copy) reads each enumerable own property once and stores the copied value on the clone as a standard property
(configurable, enumerable, and writable), regardless of how it was defined on the original. The result is a static
snapshot of the original at the time of copying:

- Getters are called, and the value they return is copied in place of the getter
- Setters are dropped, so writing to the copy only changes its stored value
- Read-only and non-configurable properties become writable and configurable

Because values are assigned to the clone, a setter inherited from the clone's prototype for the same key receives the
copied value instead of an own property being created. [`copyStrict`](#copystrict) preserves the original property
descriptors, including getters and setters, if you need them retained.

### References are shared when circular references are possible

Values with nested contents (objects, arrays, `Map`s, and `Set`s) can contain circular references, so they are tracked
in the [`cache`](#cache), and every reference to the same instance shares one copy. [`copyStrict`](#copystrict) also
copies custom properties on every other value (`ArrayBuffer`, typed arrays, `Blob`, `DataView`, `Date`, `RegExp`, and
primitive wrappers such as `new String()`), which makes circular references possible for those too, so they are tracked
and shared as well. This includes a `DataView` and the buffer it views, which share the copied buffer.

[`copy`](#copy) skips the cache for those other values for performance, so each reference gets its own copy (e.g.,
`copy({ a: date, b: date })` produces two separate `Date` objects).

### Typed arrays copy only the memory they view

Each typed array is copied into a new buffer containing only the range it views, so the copy has a `byteOffset` of `0`,
and typed arrays that shared a buffer in the original do not share one in the copy. Copying the full underlying buffer
would preserve that sharing, but can be very costly: small Node `Buffer`s are slices of a shared 8KB pool, so each would
copy the entire pool. A `DataView`, by contrast, copies its full buffer and keeps its `byteOffset`.

## Benchmarks

#### Simple objects

_Small number of properties, all values are primitives_

```bash
┌────────────────────┬────────────────┐
│ Name               │ Ops / sec      │
├────────────────────┼────────────────┤
│ fast-copy          │ 4691100.447041 │
├────────────────────┼────────────────┤
│ fast-copy (strict) │ 3199219.762228 │
├────────────────────┼────────────────┤
│ lodash.cloneDeep   │ 2696862.235376 │
├────────────────────┼────────────────┤
│ clone              │ 2426749.851828 │
├────────────────────┼────────────────┤
│ ramda              │ 2278397.482431 │
├────────────────────┼────────────────┤
│ fast-clone         │ 2190029.860151 │
├────────────────────┼────────────────┤
│ deepclone          │ 1241416.283236 │
└────────────────────┴────────────────┘
Fastest was "fast-copy".
```

#### Complex objects

_Large number of properties, values are a combination of primitives and complex objects_

```bash
┌────────────────────┬───────────────┐
│ Name               │ Ops / sec     │
├────────────────────┼───────────────┤
│ fast-copy          │ 149439.30263  │
├────────────────────┼───────────────┤
│ deepclone          │ 131501.309808 │
├────────────────────┼───────────────┤
│ ramda              │ 105161.747843 │
├────────────────────┼───────────────┤
│ fast-clone         │ 101472.360116 │
├────────────────────┼───────────────┤
│ clone              │ 79821.005135  │
├────────────────────┼───────────────┤
│ fast-copy (strict) │ 75651.44961   │
├────────────────────┼───────────────┤
│ lodash.cloneDeep   │ 56264.638648  │
└────────────────────┴───────────────┘
Fastest was "fast-copy".
```

#### Big data

_Very large number of properties with high amount of nesting, mainly objects and arrays_

```bash
┌────────────────────┬────────────┐
│ Name               │ Ops / sec  │
├────────────────────┼────────────┤
│ fast-copy          │ 633.468489 │
├────────────────────┼────────────┤
│ fast-clone         │ 380.501032 │
├────────────────────┼────────────┤
│ fast-copy (strict) │ 380.24112  │
├────────────────────┼────────────┤
│ lodash.cloneDeep   │ 181.789573 │
├────────────────────┼────────────┤
│ deepclone          │ 170.46305  │
├────────────────────┼────────────┤
│ clone              │ 128.175008 │
├────────────────────┼────────────┤
│ ramda              │ 42.339667  │
└────────────────────┴────────────┘
Fastest was "fast-copy".
```

#### Circular objects

_Simple object with a deeply nested reference to itself_

```bash
┌────────────────────┬────────────────┐
│ Name               │ Ops / sec      │
├────────────────────┼────────────────┤
│ fast-copy          │ 2472199.156721 │
├────────────────────┼────────────────┤
│ fast-copy (strict) │ 2004785.964814 │
├────────────────────┼────────────────┤
│ deepclone          │ 1335221.473344 │
├────────────────────┼────────────────┤
│ lodash.cloneDeep   │ 1090438.875229 │
├────────────────────┼────────────────┤
│ clone              │ 1001390.386735 │
├────────────────────┼────────────────┤
│ ramda              │ 668390.385915  │
├────────────────────┼────────────────┤
│ fast-clone         │ 0              │
└────────────────────┴────────────────┘
Fastest was "fast-copy".
```

#### Special objects

_Custom constructors, React components, etc_

```bash
┌────────────────────┬───────────────┐
│ Name               │ Ops / sec     │
├────────────────────┼───────────────┤
│ fast-copy          │ 154217.104021 │
├────────────────────┼───────────────┤
│ clone              │ 82453.300428  │
├────────────────────┼───────────────┤
│ lodash.cloneDeep   │ 71769.121067  │
├────────────────────┼───────────────┤
│ fast-clone         │ 62723.157482  │
├────────────────────┼───────────────┤
│ ramda              │ 36083.76561   │
├────────────────────┼───────────────┤
│ deepclone          │ 27979.589941  │
├────────────────────┼───────────────┤
│ fast-copy (strict) │ 26575.965642  │
└────────────────────┴───────────────┘
Fastest was "fast-copy".
```
