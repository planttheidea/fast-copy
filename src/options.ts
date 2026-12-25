import {
  copyArrayBuffer,
  copyArrayBufferStrict,
  copyArray,
  copyArrayStrict,
  copyBlob,
  copyBlobStrict,
  copyBoxedPrimitive,
  copyBoxedPrimitiveStrict,
  copyDataView,
  copyDataViewStrict,
  copyDate,
  copyDateStrict,
  copyMap,
  copyMapStrict,
  copyObject,
  copyObjectStrict,
  copyPrimitiveWrapper,
  copyPrimitiveWrapperStrict,
  copyRegExp,
  copyRegExpStrict,
  copySelf,
  copySet,
  copySetStrict,
  copyStringStrict,
} from './copier.js';
import type { InternalCopier } from './copier.ts';
import type { Cache } from './utils.ts';

export interface CopierMethods {
  array?: InternalCopier<any[]>;
  arrayBuffer?: InternalCopier<ArrayBuffer>;
  asyncGenerator?: InternalCopier<AsyncGenerator>;
  blob?: InternalCopier<Blob>;
  dataView?: InternalCopier<DataView>;
  date?: InternalCopier<Date>;
  error?: InternalCopier<Error>;
  generator?: InternalCopier<Generator>;
  map?: InternalCopier<Map<any, any>>;
  object?: InternalCopier<Record<string, any>>;
  regExp?: InternalCopier<RegExp>;
  set?: InternalCopier<Set<any>>;
}

interface Copiers {
  [key: string]: InternalCopier<any> | undefined;

  Arguments: InternalCopier<Record<string, any>>;
  Array: InternalCopier<any[]>;
  ArrayBuffer: InternalCopier<ArrayBuffer>;
  AsyncGenerator: InternalCopier<AsyncGenerator>;
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  BigInt: InternalCopier<BigInt>;
  BigInt64Array: InternalCopier<ArrayBuffer>;
  BigUint64Array: InternalCopier<ArrayBuffer>;
  Blob: InternalCopier<Blob>;
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  Boolean: InternalCopier<Boolean>;
  DataView: InternalCopier<DataView>;
  Date: InternalCopier<Date>;
  Error: InternalCopier<Error>;
  Float16Array: InternalCopier<ArrayBuffer>;
  Float32Array: InternalCopier<ArrayBuffer>;
  Float64Array: InternalCopier<ArrayBuffer>;
  Generator: InternalCopier<Generator>;
  Int8Array: InternalCopier<ArrayBuffer>;
  Int16Array: InternalCopier<ArrayBuffer>;
  Int32Array: InternalCopier<ArrayBuffer>;
  Map: InternalCopier<Map<any, any>>;
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  Number: InternalCopier<Number>;
  Object: InternalCopier<Record<string, any>>;
  Promise: InternalCopier<Promise<any>>;
  RegExp: InternalCopier<RegExp>;
  Set: InternalCopier<Set<any>>;
  SharedArrayBuffer: InternalCopier<SharedArrayBuffer>;
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  String: InternalCopier<String>;
  // eslint-disable-next-line @typescript-eslint/no-wrapper-object-types
  Symbol: InternalCopier<Symbol>;
  WeakMap: InternalCopier<WeakMap<any, any>>;
  WeakSet: InternalCopier<WeakSet<any>>;
  Uint8Array: InternalCopier<ArrayBuffer>;
  Uint8ClampedArray: InternalCopier<ArrayBuffer>;
  Uint16Array: InternalCopier<ArrayBuffer>;
  Uint32Array: InternalCopier<ArrayBuffer>;
}

export interface CreateCopierOptions {
  /**
   * Creates the cache used to track values already copied, which is what allows circular
   * references to resolve to their clone instead of recursing infinitely. A new cache is
   * created for each top-level copy. Since it only needs to satisfy the `has` / `get` /
   * `set` contract, a bounded implementation such as an LRU cache can be used to trade
   * circular reference handling for a smaller memory footprint.
   *
   * @default () => new WeakMap()
   */
  createCache?: () => Cache;
  /**
   * The maximum number of nested objects to traverse before throwing a
   * `MaxDepthExceededError`. Pass `Infinity` to traverse without a limit.
   *
   * @default 1000
   */
  maxDepth?: number;
  /**
   * Overrides of the copiers used for specific object types, allowing custom copy
   * semantics for those types. Any type not overridden uses its default copier. Each
   * method receives the value to copy and the current `State`, and is responsible for
   * populating `state.cache` and recursing via `state.copier` if it wants circular
   * reference handling and deep copies respectively.
   */
  methods?: CopierMethods;
  /**
   * Copies all own properties with their original property descriptors, including
   * non-enumerable properties, symbols, and non-index properties on arrays.
   *
   * @note
   * This is significantly slower than the default "loose" copy, so it should only be used
   * when the exact shape of the original must be replicated.
   *
   * @default false
   */
  strict?: boolean;
}

export interface RequiredCreateCopierOptions extends Omit<Required<CreateCopierOptions>, 'methods'> {
  copiers: Copiers;
  methods: Required<CopierMethods>;
}

/**
 * The maximum depth traversed when none is provided.
 *
 * @note
 * This is deliberately below the depth at which the native call stack is exhausted
 * (~1875 for strict copies in node), so that untrusted, deeply-nested values fail with a
 * catchable, descriptive error instead of a raw `RangeError`.
 */
export const DEFAULT_MAX_DEPTH = 1000;

export function createDefaultCache(): Cache {
  return new WeakMap();
}

export function getOptions({
  createCache: createCacheOverride,
  maxDepth,
  methods: methodsOverride,
  strict,
}: CreateCopierOptions): RequiredCreateCopierOptions {
  const defaultMethods = {
    array: strict ? copyArrayStrict : copyArray,
    arrayBuffer: strict ? copyArrayBufferStrict : copyArrayBuffer,
    asyncGenerator: copySelf,
    blob: strict ? copyBlobStrict : copyBlob,
    dataView: strict ? copyDataViewStrict : copyDataView,
    date: strict ? copyDateStrict : copyDate,
    error: copySelf,
    generator: copySelf,
    map: strict ? copyMapStrict : copyMap,
    object: strict ? copyObjectStrict : copyObject,
    regExp: strict ? copyRegExpStrict : copyRegExp,
    set: strict ? copySetStrict : copySet,
  };

  const methods = methodsOverride ? Object.assign(defaultMethods, methodsOverride) : defaultMethods;
  const copiers = getTagSpecificCopiers(methods, strict);
  const createCache = createCacheOverride || createDefaultCache;

  // Extra safety check to ensure that object and array copiers are always provided,
  // avoiding runtime errors.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (!copiers.Object || !copiers.Array) {
    throw new Error('An object and array copier must be provided.');
  }

  return {
    createCache,
    copiers,
    maxDepth: maxDepth == null ? DEFAULT_MAX_DEPTH : maxDepth,
    methods,
    strict: Boolean(strict),
  };
}

/**
 * Get the copiers used for each specific object tag.
 */
export function getTagSpecificCopiers(methods: Required<CopierMethods>, strict: boolean | undefined): Copiers {
  const copyPrimitive = strict ? copyPrimitiveWrapperStrict : copyPrimitiveWrapper;

  // A `null` prototype is used so that a value carrying a custom `Symbol.toStringTag`
  // cannot resolve to an inherited `Object.prototype` member as its copier. Without it,
  // a tag such as `toString` or `valueOf` finds a function on the prototype chain and
  // that function is invoked in place of a real copier.
  return Object.assign(Object.create(null) as Copiers, {
    Arguments: methods.object,
    Array: methods.array,
    ArrayBuffer: methods.arrayBuffer,
    AsyncGenerator: methods.asyncGenerator,
    BigInt: strict ? copyBoxedPrimitiveStrict : copyBoxedPrimitive,
    BigInt64Array: methods.arrayBuffer,
    BigUint64Array: methods.arrayBuffer,
    Blob: methods.blob,
    Boolean: copyPrimitive,
    DataView: methods.dataView,
    Date: methods.date,
    Error: methods.error,
    Float16Array: methods.arrayBuffer,
    Float32Array: methods.arrayBuffer,
    Float64Array: methods.arrayBuffer,
    Generator: methods.generator,
    Int8Array: methods.arrayBuffer,
    Int16Array: methods.arrayBuffer,
    Int32Array: methods.arrayBuffer,
    Map: methods.map,
    Number: copyPrimitive,
    Object: methods.object,
    Promise: copySelf,
    RegExp: methods.regExp,
    Set: methods.set,
    SharedArrayBuffer: methods.arrayBuffer,
    String: strict ? copyStringStrict : copyPrimitiveWrapper,
    Symbol: strict ? copyBoxedPrimitiveStrict : copyBoxedPrimitive,
    WeakMap: copySelf,
    WeakSet: copySelf,
    Uint8Array: methods.arrayBuffer,
    Uint8ClampedArray: methods.arrayBuffer,
    Uint16Array: methods.arrayBuffer,
    Uint32Array: methods.arrayBuffer,
  });
}
