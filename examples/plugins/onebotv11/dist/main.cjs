"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// node_modules/ws/lib/constants.js
var require_constants = __commonJS({
  "node_modules/ws/lib/constants.js"(exports2, module2) {
    "use strict";
    var BINARY_TYPES = ["nodebuffer", "arraybuffer", "fragments"];
    var hasBlob = typeof Blob !== "undefined";
    if (hasBlob) BINARY_TYPES.push("blob");
    module2.exports = {
      BINARY_TYPES,
      CLOSE_TIMEOUT: 3e4,
      EMPTY_BUFFER: Buffer.alloc(0),
      GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      hasBlob,
      kForOnEventAttribute: /* @__PURE__ */ Symbol("kIsForOnEventAttribute"),
      kListener: /* @__PURE__ */ Symbol("kListener"),
      kStatusCode: /* @__PURE__ */ Symbol("status-code"),
      kWebSocket: /* @__PURE__ */ Symbol("websocket"),
      NOOP: () => {
      }
    };
  }
});

// node_modules/ws/lib/buffer-util.js
var require_buffer_util = __commonJS({
  "node_modules/ws/lib/buffer-util.js"(exports2, module2) {
    "use strict";
    var { websocketMask, websocketUnmask } = require("http");
    var {
      types: { isAnyArrayBuffer }
    } = require("util");
    var { EMPTY_BUFFER } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    function concat(list, totalLength) {
      if (list.length === 0) return EMPTY_BUFFER;
      if (list.length === 1) return list[0];
      const target = Buffer.allocUnsafe(totalLength);
      let offset = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = list[i];
        target.set(buf, offset);
        offset += buf.length;
      }
      if (offset < totalLength) {
        return new FastBuffer(target.buffer, target.byteOffset, offset);
      }
      return target;
    }
    function _mask(source, mask, output, offset, length) {
      for (let i = 0; i < length; i++) {
        output[offset + i] = source[i] ^ mask[i & 3];
      }
    }
    function _unmask(buffer, mask) {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] ^= mask[i & 3];
      }
    }
    function toArrayBuffer(buf) {
      if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
      }
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
    }
    function toBuffer(data) {
      toBuffer.readOnly = true;
      if (Buffer.isBuffer(data)) return data;
      let buf;
      if (isAnyArrayBuffer(data)) {
        buf = new FastBuffer(data);
      } else if (ArrayBuffer.isView(data)) {
        buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
      } else {
        buf = Buffer.from(data);
        toBuffer.readOnly = false;
      }
      return buf;
    }
    module2.exports = {
      concat,
      mask: _mask,
      toArrayBuffer,
      toBuffer,
      unmask: _unmask
    };
    if (websocketMask) {
      module2.exports.mask = function(source, mask, output, offset, length) {
        if (length < 24) _mask(source, mask, output, offset, length);
        else websocketMask(source, mask, output, offset, length);
      };
      module2.exports.unmask = function(buffer, mask) {
        if (buffer.length < 24) _unmask(buffer, mask);
        else websocketUnmask(buffer, mask);
      };
    } else if (!process.env.WS_NO_BUFFER_UTIL) {
      try {
        const bufferUtil = require("bufferutil");
        module2.exports.mask = function(source, mask, output, offset, length) {
          if (length < 48) _mask(source, mask, output, offset, length);
          else bufferUtil.mask(source, mask, output, offset, length);
        };
        module2.exports.unmask = function(buffer, mask) {
          if (buffer.length < 32) _unmask(buffer, mask);
          else bufferUtil.unmask(buffer, mask);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/limiter.js
var require_limiter = __commonJS({
  "node_modules/ws/lib/limiter.js"(exports2, module2) {
    "use strict";
    var kDone = /* @__PURE__ */ Symbol("kDone");
    var kRun = /* @__PURE__ */ Symbol("kRun");
    var Limiter = class {
      /**
       * Creates a new `Limiter`.
       *
       * @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
       *     to run concurrently
       */
      constructor(concurrency) {
        this[kDone] = () => {
          this.pending--;
          this[kRun]();
        };
        this.concurrency = concurrency || Infinity;
        this.jobs = [];
        this.pending = 0;
      }
      /**
       * Adds a job to the queue.
       *
       * @param {Function} job The job to run
       * @public
       */
      add(job) {
        this.jobs.push(job);
        this[kRun]();
      }
      /**
       * Removes a job from the queue and runs it if possible.
       *
       * @private
       */
      [kRun]() {
        if (this.pending === this.concurrency) return;
        if (this.jobs.length) {
          const job = this.jobs.shift();
          this.pending++;
          job(this[kDone]);
        }
      }
    };
    module2.exports = Limiter;
  }
});

// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = __commonJS({
  "node_modules/ws/lib/permessage-deflate.js"(exports2, module2) {
    "use strict";
    var zlib = require("zlib");
    var bufferUtil = require_buffer_util();
    var Limiter = require_limiter();
    var { kStatusCode } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    var TRAILER = Buffer.from([0, 0, 255, 255]);
    var kPerMessageDeflate = /* @__PURE__ */ Symbol("permessage-deflate");
    var kTotalLength = /* @__PURE__ */ Symbol("total-length");
    var kCallback = /* @__PURE__ */ Symbol("callback");
    var kBuffers = /* @__PURE__ */ Symbol("buffers");
    var kError = /* @__PURE__ */ Symbol("error");
    var windowBitsRegex = /^(?:[89]|1[0-5])$/;
    var zlibLimiter;
    var PerMessageDeflate2 = class {
      /**
       * Creates a PerMessageDeflate instance.
       *
       * @param {Object} [options] Configuration options
       * @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
       *     for, or request, a custom client window size
       * @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
       *     acknowledge disabling of client context takeover
       * @param {Number} [options.concurrencyLimit=10] The number of concurrent
       *     calls to zlib
       * @param {Boolean} [options.isServer=false] Create the instance in either
       *     server or client mode
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
       *     use of a custom server window size
       * @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
       *     disabling of server context takeover
       * @param {Number} [options.threshold=1024] Size (in bytes) below which
       *     messages should not be compressed if context takeover is disabled
       * @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
       *     deflate
       * @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
       *     inflate
       */
      constructor(options) {
        this._options = options || {};
        this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
        this._maxPayload = this._options.maxPayload | 0;
        this._isServer = !!this._options.isServer;
        this._deflate = null;
        this._inflate = null;
        this.params = null;
        if (!zlibLimiter) {
          const concurrency = this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10;
          zlibLimiter = new Limiter(concurrency);
        }
      }
      /**
       * @type {String}
       */
      static get extensionName() {
        return "permessage-deflate";
      }
      /**
       * Create an extension negotiation offer.
       *
       * @return {Object} Extension parameters
       * @public
       */
      offer() {
        const params = {};
        if (this._options.serverNoContextTakeover) {
          params.server_no_context_takeover = true;
        }
        if (this._options.clientNoContextTakeover) {
          params.client_no_context_takeover = true;
        }
        if (this._options.serverMaxWindowBits) {
          params.server_max_window_bits = this._options.serverMaxWindowBits;
        }
        if (this._options.clientMaxWindowBits) {
          params.client_max_window_bits = this._options.clientMaxWindowBits;
        } else if (this._options.clientMaxWindowBits == null) {
          params.client_max_window_bits = true;
        }
        return params;
      }
      /**
       * Accept an extension negotiation offer/response.
       *
       * @param {Array} configurations The extension negotiation offers/response
       * @return {Object} Accepted configuration
       * @public
       */
      accept(configurations) {
        configurations = this.normalizeParams(configurations);
        this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
        return this.params;
      }
      /**
       * Releases all resources used by the extension.
       *
       * @public
       */
      cleanup() {
        if (this._inflate) {
          this._inflate.close();
          this._inflate = null;
        }
        if (this._deflate) {
          const callback = this._deflate[kCallback];
          this._deflate.close();
          this._deflate = null;
          if (callback) {
            callback(
              new Error(
                "The deflate stream was closed while data was being processed"
              )
            );
          }
        }
      }
      /**
       *  Accept an extension negotiation offer.
       *
       * @param {Array} offers The extension negotiation offers
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsServer(offers) {
        const opts = this._options;
        const accepted = offers.find((params) => {
          if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) {
            return false;
          }
          return true;
        });
        if (!accepted) {
          throw new Error("None of the extension offers can be accepted");
        }
        if (opts.serverNoContextTakeover) {
          accepted.server_no_context_takeover = true;
        }
        if (opts.clientNoContextTakeover) {
          accepted.client_no_context_takeover = true;
        }
        if (typeof opts.serverMaxWindowBits === "number") {
          accepted.server_max_window_bits = opts.serverMaxWindowBits;
        }
        if (typeof opts.clientMaxWindowBits === "number") {
          accepted.client_max_window_bits = opts.clientMaxWindowBits;
        } else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) {
          delete accepted.client_max_window_bits;
        }
        return accepted;
      }
      /**
       * Accept the extension negotiation response.
       *
       * @param {Array} response The extension negotiation response
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsClient(response) {
        const params = response[0];
        if (this._options.clientNoContextTakeover === false && params.client_no_context_takeover) {
          throw new Error('Unexpected parameter "client_no_context_takeover"');
        }
        if (!params.client_max_window_bits) {
          if (typeof this._options.clientMaxWindowBits === "number") {
            params.client_max_window_bits = this._options.clientMaxWindowBits;
          }
        } else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) {
          throw new Error(
            'Unexpected or invalid parameter "client_max_window_bits"'
          );
        }
        return params;
      }
      /**
       * Normalize parameters.
       *
       * @param {Array} configurations The extension negotiation offers/response
       * @return {Array} The offers/response with normalized parameters
       * @private
       */
      normalizeParams(configurations) {
        configurations.forEach((params) => {
          Object.keys(params).forEach((key) => {
            let value = params[key];
            if (value.length > 1) {
              throw new Error(`Parameter "${key}" must have only a single value`);
            }
            value = value[0];
            if (key === "client_max_window_bits") {
              if (value !== true) {
                if (!windowBitsRegex.test(value)) {
                  throw new TypeError(
                    `Invalid value for parameter "${key}": ${value}`
                  );
                }
                value = +value;
              } else if (!this._isServer) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else if (key === "server_max_window_bits") {
              if (!windowBitsRegex.test(value)) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
              value = +value;
            } else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
              if (value !== true) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else {
              throw new Error(`Unknown parameter "${key}"`);
            }
            params[key] = value;
          });
        });
        return configurations;
      }
      /**
       * Decompress data. Concurrency limited.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      decompress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._decompress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Compress data. Concurrency limited.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      compress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._compress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Decompress data.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _decompress(data, fin, callback) {
        const endpoint = this._isServer ? "client" : "server";
        if (!this._inflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._inflate = zlib.createInflateRaw({
            ...this._options.zlibInflateOptions,
            windowBits
          });
          this._inflate[kPerMessageDeflate] = this;
          this._inflate[kTotalLength] = 0;
          this._inflate[kBuffers] = [];
          this._inflate.on("error", inflateOnError);
          this._inflate.on("data", inflateOnData);
        }
        this._inflate[kCallback] = callback;
        this._inflate.write(data);
        if (fin) this._inflate.write(TRAILER);
        this._inflate.flush(() => {
          const err = this._inflate[kError];
          if (err) {
            this._inflate.close();
            this._inflate = null;
            callback(err);
            return;
          }
          const data2 = bufferUtil.concat(
            this._inflate[kBuffers],
            this._inflate[kTotalLength]
          );
          if (this._inflate._readableState.endEmitted) {
            this._inflate.close();
            this._inflate = null;
          } else {
            this._inflate[kTotalLength] = 0;
            this._inflate[kBuffers] = [];
            if (fin && this.params[`${endpoint}_no_context_takeover`]) {
              this._inflate.reset();
            }
          }
          callback(null, data2);
        });
      }
      /**
       * Compress data.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _compress(data, fin, callback) {
        const endpoint = this._isServer ? "server" : "client";
        if (!this._deflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._deflate = zlib.createDeflateRaw({
            ...this._options.zlibDeflateOptions,
            windowBits
          });
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          this._deflate.on("data", deflateOnData);
        }
        this._deflate[kCallback] = callback;
        this._deflate.write(data);
        this._deflate.flush(zlib.Z_SYNC_FLUSH, () => {
          if (!this._deflate) {
            return;
          }
          let data2 = bufferUtil.concat(
            this._deflate[kBuffers],
            this._deflate[kTotalLength]
          );
          if (fin) {
            data2 = new FastBuffer(data2.buffer, data2.byteOffset, data2.length - 4);
          }
          this._deflate[kCallback] = null;
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          if (fin && this.params[`${endpoint}_no_context_takeover`]) {
            this._deflate.reset();
          }
          callback(null, data2);
        });
      }
    };
    module2.exports = PerMessageDeflate2;
    function deflateOnData(chunk) {
      this[kBuffers].push(chunk);
      this[kTotalLength] += chunk.length;
    }
    function inflateOnData(chunk) {
      this[kTotalLength] += chunk.length;
      if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
        this[kBuffers].push(chunk);
        return;
      }
      this[kError] = new RangeError("Max payload size exceeded");
      this[kError].code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
      this[kError][kStatusCode] = 1009;
      this.removeListener("data", inflateOnData);
      this.reset();
    }
    function inflateOnError(err) {
      this[kPerMessageDeflate]._inflate = null;
      if (this[kError]) {
        this[kCallback](this[kError]);
        return;
      }
      err[kStatusCode] = 1007;
      this[kCallback](err);
    }
  }
});

// node_modules/ws/lib/validation.js
var require_validation = __commonJS({
  "node_modules/ws/lib/validation.js"(exports2, module2) {
    "use strict";
    var { isUtf8 } = require("buffer");
    var { hasBlob } = require_constants();
    var tokenChars = [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 0 - 15
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 16 - 31
      0,
      1,
      0,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      // 32 - 47
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      // 48 - 63
      0,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 64 - 79
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      // 80 - 95
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 96 - 111
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0
      // 112 - 127
    ];
    function isValidStatusCode(code) {
      return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
    }
    function _isValidUTF8(buf) {
      const len = buf.length;
      let i = 0;
      while (i < len) {
        if ((buf[i] & 128) === 0) {
          i++;
        } else if ((buf[i] & 224) === 192) {
          if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) {
            return false;
          }
          i += 2;
        } else if ((buf[i] & 240) === 224) {
          if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || // Overlong
          buf[i] === 237 && (buf[i + 1] & 224) === 160) {
            return false;
          }
          i += 3;
        } else if ((buf[i] & 248) === 240) {
          if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || // Overlong
          buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) {
            return false;
          }
          i += 4;
        } else {
          return false;
        }
      }
      return true;
    }
    function isBlob(value) {
      return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
    }
    module2.exports = {
      isBlob,
      isValidStatusCode,
      isValidUTF8: _isValidUTF8,
      tokenChars
    };
    if (isUtf8) {
      module2.exports.isValidUTF8 = function(buf) {
        return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
      };
    } else if (!process.env.WS_NO_UTF_8_VALIDATE) {
      try {
        const isValidUTF8 = require("utf-8-validate");
        module2.exports.isValidUTF8 = function(buf) {
          return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/receiver.js
var require_receiver = __commonJS({
  "node_modules/ws/lib/receiver.js"(exports2, module2) {
    "use strict";
    var { Writable } = require("stream");
    var PerMessageDeflate2 = require_permessage_deflate();
    var {
      BINARY_TYPES,
      EMPTY_BUFFER,
      kStatusCode,
      kWebSocket
    } = require_constants();
    var { concat, toArrayBuffer, unmask } = require_buffer_util();
    var { isValidStatusCode, isValidUTF8 } = require_validation();
    var FastBuffer = Buffer[Symbol.species];
    var GET_INFO = 0;
    var GET_PAYLOAD_LENGTH_16 = 1;
    var GET_PAYLOAD_LENGTH_64 = 2;
    var GET_MASK = 3;
    var GET_DATA = 4;
    var INFLATING = 5;
    var DEFER_EVENT = 6;
    var Receiver2 = class extends Writable {
      /**
       * Creates a Receiver instance.
       *
       * @param {Object} [options] Options object
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {String} [options.binaryType=nodebuffer] The type for binary data
       * @param {Object} [options.extensions] An object containing the negotiated
       *     extensions
       * @param {Boolean} [options.isServer=false] Specifies whether to operate in
       *     client or server mode
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       */
      constructor(options = {}) {
        super();
        this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
        this._binaryType = options.binaryType || BINARY_TYPES[0];
        this._extensions = options.extensions || {};
        this._isServer = !!options.isServer;
        this._maxBufferedChunks = options.maxBufferedChunks | 0;
        this._maxFragments = options.maxFragments | 0;
        this._maxPayload = options.maxPayload | 0;
        this._skipUTF8Validation = !!options.skipUTF8Validation;
        this[kWebSocket] = void 0;
        this._bufferedBytes = 0;
        this._buffers = [];
        this._compressed = false;
        this._payloadLength = 0;
        this._mask = void 0;
        this._fragmented = 0;
        this._masked = false;
        this._fin = false;
        this._opcode = 0;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._numFragments = 0;
        this._fragments = [];
        this._errored = false;
        this._loop = false;
        this._state = GET_INFO;
      }
      /**
       * Implements `Writable.prototype._write()`.
       *
       * @param {Buffer} chunk The chunk of data to write
       * @param {String} encoding The character encoding of `chunk`
       * @param {Function} cb Callback
       * @private
       */
      _write(chunk, encoding, cb) {
        if (this._opcode === 8 && this._state == GET_INFO) return cb();
        if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
          cb(
            this.createError(
              RangeError,
              "Too many buffered chunks",
              false,
              1008,
              "WS_ERR_TOO_MANY_BUFFERED_PARTS"
            )
          );
          return;
        }
        this._bufferedBytes += chunk.length;
        this._buffers.push(chunk);
        this.startLoop(cb);
      }
      /**
       * Consumes `n` bytes from the buffered data.
       *
       * @param {Number} n The number of bytes to consume
       * @return {Buffer} The consumed bytes
       * @private
       */
      consume(n) {
        this._bufferedBytes -= n;
        if (n === this._buffers[0].length) return this._buffers.shift();
        if (n < this._buffers[0].length) {
          const buf = this._buffers[0];
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + n,
            buf.length - n
          );
          return new FastBuffer(buf.buffer, buf.byteOffset, n);
        }
        const dst = Buffer.allocUnsafe(n);
        do {
          const buf = this._buffers[0];
          const offset = dst.length - n;
          if (n >= buf.length) {
            dst.set(this._buffers.shift(), offset);
          } else {
            dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
            this._buffers[0] = new FastBuffer(
              buf.buffer,
              buf.byteOffset + n,
              buf.length - n
            );
          }
          n -= buf.length;
        } while (n > 0);
        return dst;
      }
      /**
       * Starts the parsing loop.
       *
       * @param {Function} cb Callback
       * @private
       */
      startLoop(cb) {
        this._loop = true;
        do {
          switch (this._state) {
            case GET_INFO:
              this.getInfo(cb);
              break;
            case GET_PAYLOAD_LENGTH_16:
              this.getPayloadLength16(cb);
              break;
            case GET_PAYLOAD_LENGTH_64:
              this.getPayloadLength64(cb);
              break;
            case GET_MASK:
              this.getMask();
              break;
            case GET_DATA:
              this.getData(cb);
              break;
            case INFLATING:
            case DEFER_EVENT:
              this._loop = false;
              return;
          }
        } while (this._loop);
        if (!this._errored) cb();
      }
      /**
       * Reads the first two bytes of a frame.
       *
       * @param {Function} cb Callback
       * @private
       */
      getInfo(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        let buf = this._buffers[0];
        if (buf.length > 2) {
          this._bufferedBytes -= 2;
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + 2,
            buf.length - 2
          );
        } else {
          buf = this.consume(2);
        }
        if ((buf[0] & 48) !== 0) {
          const error = this.createError(
            RangeError,
            "RSV2 and RSV3 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_2_3"
          );
          cb(error);
          return;
        }
        const compressed = (buf[0] & 64) === 64;
        if (compressed && !this._extensions[PerMessageDeflate2.extensionName]) {
          const error = this.createError(
            RangeError,
            "RSV1 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_1"
          );
          cb(error);
          return;
        }
        this._fin = (buf[0] & 128) === 128;
        this._opcode = buf[0] & 15;
        this._payloadLength = buf[1] & 127;
        if (this._opcode === 0) {
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (!this._fragmented) {
            const error = this.createError(
              RangeError,
              "invalid opcode 0",
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._opcode = this._fragmented;
        } else if (this._opcode === 1 || this._opcode === 2) {
          if (this._fragmented) {
            const error = this.createError(
              RangeError,
              `invalid opcode ${this._opcode}`,
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._compressed = compressed;
        } else if (this._opcode > 7 && this._opcode < 11) {
          if (!this._fin) {
            const error = this.createError(
              RangeError,
              "FIN must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_FIN"
            );
            cb(error);
            return;
          }
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
            const error = this.createError(
              RangeError,
              `invalid payload length ${this._payloadLength}`,
              true,
              1002,
              "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"
            );
            cb(error);
            return;
          }
        } else {
          const error = this.createError(
            RangeError,
            `invalid opcode ${this._opcode}`,
            true,
            1002,
            "WS_ERR_INVALID_OPCODE"
          );
          cb(error);
          return;
        }
        if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
        this._masked = (buf[1] & 128) === 128;
        if (this._isServer) {
          if (!this._masked) {
            const error = this.createError(
              RangeError,
              "MASK must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_MASK"
            );
            cb(error);
            return;
          }
        } else if (this._masked) {
          const error = this.createError(
            RangeError,
            "MASK must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_MASK"
          );
          cb(error);
          return;
        }
        if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
        else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
        else this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+16).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength16(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        this._payloadLength = this.consume(2).readUInt16BE(0);
        this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+64).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength64(cb) {
        if (this._bufferedBytes < 8) {
          this._loop = false;
          return;
        }
        const buf = this.consume(8);
        const num = buf.readUInt32BE(0);
        if (num > Math.pow(2, 53 - 32) - 1) {
          const error = this.createError(
            RangeError,
            "Unsupported WebSocket frame: payload length > 2^53 - 1",
            false,
            1009,
            "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"
          );
          cb(error);
          return;
        }
        this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
        this.haveLength(cb);
      }
      /**
       * Payload length has been read.
       *
       * @param {Function} cb Callback
       * @private
       */
      haveLength(cb) {
        if (this._payloadLength && this._opcode < 8) {
          this._totalPayloadLength += this._payloadLength;
          if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
            const error = this.createError(
              RangeError,
              "Max payload size exceeded",
              false,
              1009,
              "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            );
            cb(error);
            return;
          }
        }
        if (this._masked) this._state = GET_MASK;
        else this._state = GET_DATA;
      }
      /**
       * Reads mask bytes.
       *
       * @private
       */
      getMask() {
        if (this._bufferedBytes < 4) {
          this._loop = false;
          return;
        }
        this._mask = this.consume(4);
        this._state = GET_DATA;
      }
      /**
       * Reads data bytes.
       *
       * @param {Function} cb Callback
       * @private
       */
      getData(cb) {
        let data = EMPTY_BUFFER;
        if (this._payloadLength) {
          if (this._bufferedBytes < this._payloadLength) {
            this._loop = false;
            return;
          }
          data = this.consume(this._payloadLength);
          if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) {
            unmask(data, this._mask);
          }
        }
        this._mask = void 0;
        if (this._opcode > 7) {
          this.controlMessage(data, cb);
          return;
        }
        if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
          const error = this.createError(
            RangeError,
            "Too many message fragments",
            false,
            1008,
            "WS_ERR_TOO_MANY_BUFFERED_PARTS"
          );
          cb(error);
          return;
        }
        if (this._compressed) {
          this._state = INFLATING;
          this.decompress(data, cb);
          return;
        }
        if (data.length) {
          this._messageLength = this._totalPayloadLength;
          this._fragments.push(data);
        }
        this.dataMessage(cb);
      }
      /**
       * Decompresses data.
       *
       * @param {Buffer} data Compressed data
       * @param {Function} cb Callback
       * @private
       */
      decompress(data, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        perMessageDeflate.decompress(data, this._fin, (err, buf) => {
          if (err) return cb(err);
          if (buf.length) {
            this._messageLength += buf.length;
            if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
              const error = this.createError(
                RangeError,
                "Max payload size exceeded",
                false,
                1009,
                "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
              );
              cb(error);
              return;
            }
            this._fragments.push(buf);
          }
          this.dataMessage(cb);
          if (this._state === GET_INFO) this.startLoop(cb);
        });
      }
      /**
       * Handles a data message.
       *
       * @param {Function} cb Callback
       * @private
       */
      dataMessage(cb) {
        if (!this._fin) {
          this._state = GET_INFO;
          return;
        }
        const messageLength = this._messageLength;
        const fragments = this._fragments;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._fragmented = 0;
        this._numFragments = 0;
        this._fragments = [];
        if (this._opcode === 2) {
          let data;
          if (this._binaryType === "nodebuffer") {
            data = concat(fragments, messageLength);
          } else if (this._binaryType === "arraybuffer") {
            data = toArrayBuffer(concat(fragments, messageLength));
          } else if (this._binaryType === "blob") {
            data = new Blob(fragments);
          } else {
            data = fragments;
          }
          if (this._allowSynchronousEvents) {
            this.emit("message", data, true);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", data, true);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        } else {
          const buf = concat(fragments, messageLength);
          if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
            const error = this.createError(
              Error,
              "invalid UTF-8 sequence",
              true,
              1007,
              "WS_ERR_INVALID_UTF8"
            );
            cb(error);
            return;
          }
          if (this._state === INFLATING || this._allowSynchronousEvents) {
            this.emit("message", buf, false);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", buf, false);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        }
      }
      /**
       * Handles a control message.
       *
       * @param {Buffer} data Data to handle
       * @return {(Error|RangeError|undefined)} A possible error
       * @private
       */
      controlMessage(data, cb) {
        if (this._opcode === 8) {
          if (data.length === 0) {
            this._loop = false;
            this.emit("conclude", 1005, EMPTY_BUFFER);
            this.end();
          } else {
            const code = data.readUInt16BE(0);
            if (!isValidStatusCode(code)) {
              const error = this.createError(
                RangeError,
                `invalid status code ${code}`,
                true,
                1002,
                "WS_ERR_INVALID_CLOSE_CODE"
              );
              cb(error);
              return;
            }
            const buf = new FastBuffer(
              data.buffer,
              data.byteOffset + 2,
              data.length - 2
            );
            if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
              const error = this.createError(
                Error,
                "invalid UTF-8 sequence",
                true,
                1007,
                "WS_ERR_INVALID_UTF8"
              );
              cb(error);
              return;
            }
            this._loop = false;
            this.emit("conclude", code, buf);
            this.end();
          }
          this._state = GET_INFO;
          return;
        }
        if (this._allowSynchronousEvents) {
          this.emit(this._opcode === 9 ? "ping" : "pong", data);
          this._state = GET_INFO;
        } else {
          this._state = DEFER_EVENT;
          setImmediate(() => {
            this.emit(this._opcode === 9 ? "ping" : "pong", data);
            this._state = GET_INFO;
            this.startLoop(cb);
          });
        }
      }
      /**
       * Builds an error object.
       *
       * @param {function(new:Error|RangeError)} ErrorCtor The error constructor
       * @param {String} message The error message
       * @param {Boolean} prefix Specifies whether or not to add a default prefix to
       *     `message`
       * @param {Number} statusCode The status code
       * @param {String} errorCode The exposed error code
       * @return {(Error|RangeError)} The error
       * @private
       */
      createError(ErrorCtor, message, prefix, statusCode, errorCode) {
        this._loop = false;
        this._errored = true;
        const err = new ErrorCtor(
          prefix ? `Invalid WebSocket frame: ${message}` : message
        );
        Error.captureStackTrace(err, this.createError);
        err.code = errorCode;
        err[kStatusCode] = statusCode;
        return err;
      }
    };
    module2.exports = Receiver2;
  }
});

// node_modules/ws/lib/sender.js
var require_sender = __commonJS({
  "node_modules/ws/lib/sender.js"(exports2, module2) {
    "use strict";
    var { Duplex } = require("stream");
    var { randomFillSync } = require("crypto");
    var {
      types: { isUint8Array }
    } = require("util");
    var PerMessageDeflate2 = require_permessage_deflate();
    var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
    var { isBlob, isValidStatusCode } = require_validation();
    var { mask: applyMask, toBuffer } = require_buffer_util();
    var kByteLength = /* @__PURE__ */ Symbol("kByteLength");
    var maskBuffer = Buffer.alloc(4);
    var RANDOM_POOL_SIZE = 8 * 1024;
    var randomPool;
    var randomPoolPointer = RANDOM_POOL_SIZE;
    var DEFAULT = 0;
    var DEFLATING = 1;
    var GET_BLOB_DATA = 2;
    var Sender2 = class _Sender {
      /**
       * Creates a Sender instance.
       *
       * @param {Duplex} socket The connection socket
       * @param {Object} [extensions] An object containing the negotiated extensions
       * @param {Function} [generateMask] The function used to generate the masking
       *     key
       */
      constructor(socket, extensions, generateMask) {
        this._extensions = extensions || {};
        if (generateMask) {
          this._generateMask = generateMask;
          this._maskBuffer = Buffer.alloc(4);
        }
        this._socket = socket;
        this._firstFragment = true;
        this._compress = false;
        this._bufferedBytes = 0;
        this._queue = [];
        this._state = DEFAULT;
        this.onerror = NOOP;
        this[kWebSocket] = void 0;
      }
      /**
       * Frames a piece of data according to the HyBi WebSocket protocol.
       *
       * @param {(Buffer|String)} data The data to frame
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @return {(Buffer|String)[]} The framed data
       * @public
       */
      static frame(data, options) {
        let mask;
        let merge = false;
        let offset = 2;
        let skipMasking = false;
        if (options.mask) {
          mask = options.maskBuffer || maskBuffer;
          if (options.generateMask) {
            options.generateMask(mask);
          } else {
            if (randomPoolPointer === RANDOM_POOL_SIZE) {
              if (randomPool === void 0) {
                randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
              }
              randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
              randomPoolPointer = 0;
            }
            mask[0] = randomPool[randomPoolPointer++];
            mask[1] = randomPool[randomPoolPointer++];
            mask[2] = randomPool[randomPoolPointer++];
            mask[3] = randomPool[randomPoolPointer++];
          }
          skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
          offset = 6;
        }
        let dataLength;
        if (typeof data === "string") {
          if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) {
            dataLength = options[kByteLength];
          } else {
            data = Buffer.from(data);
            dataLength = data.length;
          }
        } else {
          dataLength = data.length;
          merge = options.mask && options.readOnly && !skipMasking;
        }
        let payloadLength = dataLength;
        if (dataLength >= 65536) {
          offset += 8;
          payloadLength = 127;
        } else if (dataLength > 125) {
          offset += 2;
          payloadLength = 126;
        }
        const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
        target[0] = options.fin ? options.opcode | 128 : options.opcode;
        if (options.rsv1) target[0] |= 64;
        target[1] = payloadLength;
        if (payloadLength === 126) {
          target.writeUInt16BE(dataLength, 2);
        } else if (payloadLength === 127) {
          target[2] = target[3] = 0;
          target.writeUIntBE(dataLength, 4, 6);
        }
        if (!options.mask) {
          return dataLength ? [target, data] : [target];
        }
        target[1] |= 128;
        target[offset - 4] = mask[0];
        target[offset - 3] = mask[1];
        target[offset - 2] = mask[2];
        target[offset - 1] = mask[3];
        if (!dataLength) return [target];
        if (skipMasking) return [target, data];
        if (merge) {
          applyMask(data, mask, target, offset, dataLength);
          return [target];
        }
        applyMask(data, mask, data, 0, dataLength);
        return [target, data];
      }
      /**
       * Sends a close message to the other peer.
       *
       * @param {Number} [code] The status code component of the body
       * @param {(String|Buffer)} [data] The message component of the body
       * @param {Boolean} [mask=false] Specifies whether or not to mask the message
       * @param {Function} [cb] Callback
       * @public
       */
      close(code, data, mask, cb) {
        let buf;
        if (code === void 0) {
          buf = EMPTY_BUFFER;
        } else if (typeof code !== "number" || !isValidStatusCode(code)) {
          throw new TypeError("First argument must be a valid error code number");
        } else if (data === void 0 || !data.length) {
          buf = Buffer.allocUnsafe(2);
          buf.writeUInt16BE(code, 0);
        } else {
          const length = Buffer.byteLength(data);
          if (length > 123) {
            throw new RangeError("The message must not be greater than 123 bytes");
          }
          buf = Buffer.allocUnsafe(2 + length);
          buf.writeUInt16BE(code, 0);
          if (typeof data === "string") {
            buf.write(data, 2);
          } else if (isUint8Array(data)) {
            buf.set(data, 2);
          } else {
            throw new TypeError("Second argument must be a string or a Uint8Array");
          }
        }
        const options = {
          [kByteLength]: buf.length,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 8,
          readOnly: false,
          rsv1: false
        };
        if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, buf, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(buf, options), cb);
        }
      }
      /**
       * Sends a ping message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      ping(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 9,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a pong message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      pong(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 10,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a data message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Object} options Options object
       * @param {Boolean} [options.binary=false] Specifies whether `data` is binary
       *     or text
       * @param {Boolean} [options.compress=false] Specifies whether or not to
       *     compress `data`
       * @param {Boolean} [options.fin=false] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Function} [cb] Callback
       * @public
       */
      send(data, options, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        let opcode = options.binary ? 2 : 1;
        let rsv1 = options.compress;
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (this._firstFragment) {
          this._firstFragment = false;
          if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) {
            rsv1 = byteLength >= perMessageDeflate._threshold;
          }
          this._compress = rsv1;
        } else {
          rsv1 = false;
          opcode = 0;
        }
        if (options.fin) this._firstFragment = true;
        const opts = {
          [kByteLength]: byteLength,
          fin: options.fin,
          generateMask: this._generateMask,
          mask: options.mask,
          maskBuffer: this._maskBuffer,
          opcode,
          readOnly,
          rsv1
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, this._compress, opts, cb]);
          } else {
            this.getBlobData(data, this._compress, opts, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, this._compress, opts, cb]);
        } else {
          this.dispatch(data, this._compress, opts, cb);
        }
      }
      /**
       * Gets the contents of a blob as binary data.
       *
       * @param {Blob} blob The blob
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     the data
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      getBlobData(blob, compress, options, cb) {
        this._bufferedBytes += options[kByteLength];
        this._state = GET_BLOB_DATA;
        blob.arrayBuffer().then((arrayBuffer) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while the blob was being read"
            );
            process.nextTick(callCallbacks, this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          const data = toBuffer(arrayBuffer);
          if (!compress) {
            this._state = DEFAULT;
            this.sendFrame(_Sender.frame(data, options), cb);
            this.dequeue();
          } else {
            this.dispatch(data, compress, options, cb);
          }
        }).catch((err) => {
          process.nextTick(onError, this, err, cb);
        });
      }
      /**
       * Dispatches a message.
       *
       * @param {(Buffer|String)} data The message to send
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     `data`
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      dispatch(data, compress, options, cb) {
        if (!compress) {
          this.sendFrame(_Sender.frame(data, options), cb);
          return;
        }
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        this._bufferedBytes += options[kByteLength];
        this._state = DEFLATING;
        perMessageDeflate.compress(data, options.fin, (_, buf) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while data was being compressed"
            );
            callCallbacks(this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          this._state = DEFAULT;
          options.readOnly = false;
          this.sendFrame(_Sender.frame(buf, options), cb);
          this.dequeue();
        });
      }
      /**
       * Executes queued send operations.
       *
       * @private
       */
      dequeue() {
        while (this._state === DEFAULT && this._queue.length) {
          const params = this._queue.shift();
          this._bufferedBytes -= params[3][kByteLength];
          Reflect.apply(params[0], this, params.slice(1));
        }
      }
      /**
       * Enqueues a send operation.
       *
       * @param {Array} params Send operation parameters.
       * @private
       */
      enqueue(params) {
        this._bufferedBytes += params[3][kByteLength];
        this._queue.push(params);
      }
      /**
       * Sends a frame.
       *
       * @param {(Buffer | String)[]} list The frame to send
       * @param {Function} [cb] Callback
       * @private
       */
      sendFrame(list, cb) {
        if (list.length === 2) {
          this._socket.cork();
          this._socket.write(list[0]);
          this._socket.write(list[1], cb);
          this._socket.uncork();
        } else {
          this._socket.write(list[0], cb);
        }
      }
    };
    module2.exports = Sender2;
    function callCallbacks(sender, err, cb) {
      if (typeof cb === "function") cb(err);
      for (let i = 0; i < sender._queue.length; i++) {
        const params = sender._queue[i];
        const callback = params[params.length - 1];
        if (typeof callback === "function") callback(err);
      }
    }
    function onError(sender, err, cb) {
      callCallbacks(sender, err, cb);
      sender.onerror(err);
    }
  }
});

// node_modules/ws/lib/event-target.js
var require_event_target = __commonJS({
  "node_modules/ws/lib/event-target.js"(exports2, module2) {
    "use strict";
    var { kForOnEventAttribute, kListener } = require_constants();
    var kCode = /* @__PURE__ */ Symbol("kCode");
    var kData = /* @__PURE__ */ Symbol("kData");
    var kError = /* @__PURE__ */ Symbol("kError");
    var kMessage = /* @__PURE__ */ Symbol("kMessage");
    var kReason = /* @__PURE__ */ Symbol("kReason");
    var kTarget = /* @__PURE__ */ Symbol("kTarget");
    var kType = /* @__PURE__ */ Symbol("kType");
    var kWasClean = /* @__PURE__ */ Symbol("kWasClean");
    var Event = class {
      /**
       * Create a new `Event`.
       *
       * @param {String} type The name of the event
       * @throws {TypeError} If the `type` argument is not specified
       */
      constructor(type) {
        this[kTarget] = null;
        this[kType] = type;
      }
      /**
       * @type {*}
       */
      get target() {
        return this[kTarget];
      }
      /**
       * @type {String}
       */
      get type() {
        return this[kType];
      }
    };
    Object.defineProperty(Event.prototype, "target", { enumerable: true });
    Object.defineProperty(Event.prototype, "type", { enumerable: true });
    var CloseEvent = class extends Event {
      /**
       * Create a new `CloseEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {Number} [options.code=0] The status code explaining why the
       *     connection was closed
       * @param {String} [options.reason=''] A human-readable string explaining why
       *     the connection was closed
       * @param {Boolean} [options.wasClean=false] Indicates whether or not the
       *     connection was cleanly closed
       */
      constructor(type, options = {}) {
        super(type);
        this[kCode] = options.code === void 0 ? 0 : options.code;
        this[kReason] = options.reason === void 0 ? "" : options.reason;
        this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
      }
      /**
       * @type {Number}
       */
      get code() {
        return this[kCode];
      }
      /**
       * @type {String}
       */
      get reason() {
        return this[kReason];
      }
      /**
       * @type {Boolean}
       */
      get wasClean() {
        return this[kWasClean];
      }
    };
    Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
    var ErrorEvent = class extends Event {
      /**
       * Create a new `ErrorEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.error=null] The error that generated this event
       * @param {String} [options.message=''] The error message
       */
      constructor(type, options = {}) {
        super(type);
        this[kError] = options.error === void 0 ? null : options.error;
        this[kMessage] = options.message === void 0 ? "" : options.message;
      }
      /**
       * @type {*}
       */
      get error() {
        return this[kError];
      }
      /**
       * @type {String}
       */
      get message() {
        return this[kMessage];
      }
    };
    Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
    Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
    var MessageEvent = class extends Event {
      /**
       * Create a new `MessageEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.data=null] The message content
       */
      constructor(type, options = {}) {
        super(type);
        this[kData] = options.data === void 0 ? null : options.data;
      }
      /**
       * @type {*}
       */
      get data() {
        return this[kData];
      }
    };
    Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
    var EventTarget = {
      /**
       * Register an event listener.
       *
       * @param {String} type A string representing the event type to listen for
       * @param {(Function|Object)} handler The listener to add
       * @param {Object} [options] An options object specifies characteristics about
       *     the event listener
       * @param {Boolean} [options.once=false] A `Boolean` indicating that the
       *     listener should be invoked at most once after being added. If `true`,
       *     the listener would be automatically removed when invoked.
       * @public
       */
      addEventListener(type, handler, options = {}) {
        for (const listener of this.listeners(type)) {
          if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            return;
          }
        }
        let wrapper;
        if (type === "message") {
          wrapper = function onMessage(data, isBinary) {
            const event = new MessageEvent("message", {
              data: isBinary ? data : data.toString()
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "close") {
          wrapper = function onClose(code, message) {
            const event = new CloseEvent("close", {
              code,
              reason: message.toString(),
              wasClean: this._closeFrameReceived && this._closeFrameSent
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "error") {
          wrapper = function onError(error) {
            const event = new ErrorEvent("error", {
              error,
              message: error.message
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "open") {
          wrapper = function onOpen() {
            const event = new Event("open");
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else {
          return;
        }
        wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
        wrapper[kListener] = handler;
        if (options.once) {
          this.once(type, wrapper);
        } else {
          this.on(type, wrapper);
        }
      },
      /**
       * Remove an event listener.
       *
       * @param {String} type A string representing the event type to remove
       * @param {(Function|Object)} handler The listener to remove
       * @public
       */
      removeEventListener(type, handler) {
        for (const listener of this.listeners(type)) {
          if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            this.removeListener(type, listener);
            break;
          }
        }
      }
    };
    module2.exports = {
      CloseEvent,
      ErrorEvent,
      Event,
      EventTarget,
      MessageEvent
    };
    function callListener(listener, thisArg, event) {
      if (typeof listener === "object" && listener.handleEvent) {
        listener.handleEvent.call(listener, event);
      } else {
        listener.call(thisArg, event);
      }
    }
  }
});

// node_modules/ws/lib/extension.js
var require_extension = __commonJS({
  "node_modules/ws/lib/extension.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function push(dest, name, elem) {
      if (dest[name] === void 0) dest[name] = [elem];
      else dest[name].push(elem);
    }
    function parse(header) {
      const offers = /* @__PURE__ */ Object.create(null);
      let params = /* @__PURE__ */ Object.create(null);
      let mustUnescape = false;
      let isEscaping = false;
      let inQuotes = false;
      let extensionName;
      let paramName;
      let start = -1;
      let code = -1;
      let end = -1;
      let i = 0;
      for (; i < header.length; i++) {
        code = header.charCodeAt(i);
        if (extensionName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (i !== 0 && (code === 32 || code === 9)) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            const name = header.slice(start, end);
            if (code === 44) {
              push(offers, name, params);
              params = /* @__PURE__ */ Object.create(null);
            } else {
              extensionName = name;
            }
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else if (paramName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (code === 32 || code === 9) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            push(params, header.slice(start, end), true);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            start = end = -1;
          } else if (code === 61 && start !== -1 && end === -1) {
            paramName = header.slice(start, i);
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else {
          if (isEscaping) {
            if (tokenChars[code] !== 1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (start === -1) start = i;
            else if (!mustUnescape) mustUnescape = true;
            isEscaping = false;
          } else if (inQuotes) {
            if (tokenChars[code] === 1) {
              if (start === -1) start = i;
            } else if (code === 34 && start !== -1) {
              inQuotes = false;
              end = i;
            } else if (code === 92) {
              isEscaping = true;
            } else {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
          } else if (code === 34 && header.charCodeAt(i - 1) === 61) {
            inQuotes = true;
          } else if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (start !== -1 && (code === 32 || code === 9)) {
            if (end === -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            let value = header.slice(start, end);
            if (mustUnescape) {
              value = value.replace(/\\/g, "");
              mustUnescape = false;
            }
            push(params, paramName, value);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            paramName = void 0;
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        }
      }
      if (start === -1 || inQuotes || code === 32 || code === 9) {
        throw new SyntaxError("Unexpected end of input");
      }
      if (end === -1) end = i;
      const token = header.slice(start, end);
      if (extensionName === void 0) {
        push(offers, token, params);
      } else {
        if (paramName === void 0) {
          push(params, token, true);
        } else if (mustUnescape) {
          push(params, paramName, token.replace(/\\/g, ""));
        } else {
          push(params, paramName, token);
        }
        push(offers, extensionName, params);
      }
      return offers;
    }
    function format(extensions) {
      return Object.keys(extensions).map((extension2) => {
        let configurations = extensions[extension2];
        if (!Array.isArray(configurations)) configurations = [configurations];
        return configurations.map((params) => {
          return [extension2].concat(
            Object.keys(params).map((k) => {
              let values = params[k];
              if (!Array.isArray(values)) values = [values];
              return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
            })
          ).join("; ");
        }).join(", ");
      }).join(", ");
    }
    module2.exports = { format, parse };
  }
});

// node_modules/ws/lib/websocket.js
var require_websocket = __commonJS({
  "node_modules/ws/lib/websocket.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var https = require("https");
    var http3 = require("http");
    var net = require("net");
    var querystring = require("querystring");
    var tls = require("tls");
    var { randomBytes, createHash } = require("crypto");
    var { Duplex, Readable } = require("stream");
    var { URL: URL2 } = require("url");
    var PerMessageDeflate2 = require_permessage_deflate();
    var Receiver2 = require_receiver();
    var Sender2 = require_sender();
    var { isBlob } = require_validation();
    var {
      BINARY_TYPES,
      CLOSE_TIMEOUT,
      EMPTY_BUFFER,
      GUID,
      kForOnEventAttribute,
      kListener,
      kStatusCode,
      kWebSocket,
      NOOP
    } = require_constants();
    var {
      EventTarget: { addEventListener, removeEventListener }
    } = require_event_target();
    var { format, parse } = require_extension();
    var { toBuffer } = require_buffer_util();
    var kAborted = /* @__PURE__ */ Symbol("kAborted");
    var protocolVersions = [8, 13];
    var readyStates = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];
    var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
    var WebSocket2 = class _WebSocket extends EventEmitter {
      /**
       * Create a new `WebSocket`.
       *
       * @param {(String|URL)} address The URL to which to connect
       * @param {(String|String[])} [protocols] The subprotocols
       * @param {Object} [options] Connection options
       */
      constructor(address, protocols, options) {
        super();
        this._binaryType = BINARY_TYPES[0];
        this._closeCode = 1006;
        this._closeFrameReceived = false;
        this._closeFrameSent = false;
        this._closeMessage = EMPTY_BUFFER;
        this._closeTimer = null;
        this._errorEmitted = false;
        this._extensions = {};
        this._paused = false;
        this._protocol = "";
        this._readyState = _WebSocket.CONNECTING;
        this._receiver = null;
        this._sender = null;
        this._socket = null;
        if (address !== null) {
          this._bufferedAmount = 0;
          this._isServer = false;
          this._redirects = 0;
          if (protocols === void 0) {
            if (!options || options.protocols === void 0) {
              protocols = [];
            } else if (Array.isArray(options.protocols)) {
              protocols = options.protocols;
            } else {
              protocols = [options.protocols];
            }
          } else if (!Array.isArray(protocols)) {
            if (typeof protocols === "object" && protocols !== null) {
              options = protocols;
              if (options.protocols === void 0) {
                protocols = [];
              } else if (Array.isArray(options.protocols)) {
                protocols = options.protocols;
              } else {
                protocols = [options.protocols];
              }
            } else {
              protocols = [protocols];
            }
          }
          options = initAsClient(this, address, protocols, options);
        } else {
          this._isServer = true;
        }
        if (options.autoPong) {
          this._autoPong = true;
          this._autoPongComplete = () => autoPongComplete(this);
          this._pendingAutoPongs = 0;
          this._maxPendingAutoPongs = options.maxPendingAutoPongs | 0;
        }
        this._closeTimeout = options.closeTimeout;
      }
      /**
       * For historical reasons, the custom "nodebuffer" type is used by the default
       * instead of "blob".
       *
       * @type {String}
       */
      get binaryType() {
        return this._binaryType;
      }
      set binaryType(type) {
        if (!BINARY_TYPES.includes(type)) return;
        this._binaryType = type;
        if (this._receiver) this._receiver._binaryType = type;
      }
      /**
       * @type {Number}
       */
      get bufferedAmount() {
        if (!this._socket) return this._bufferedAmount;
        return this._socket._writableState.length + this._sender._bufferedBytes;
      }
      /**
       * @type {String}
       */
      get extensions() {
        return Object.keys(this._extensions).join();
      }
      /**
       * @type {Boolean}
       */
      get isPaused() {
        return this._paused;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onclose() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onerror() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onopen() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onmessage() {
        return null;
      }
      /**
       * @type {String}
       */
      get protocol() {
        return this._protocol;
      }
      /**
       * @type {Number}
       */
      get readyState() {
        return this._readyState;
      }
      /**
       * @type {String}
       */
      get url() {
        return this._url;
      }
      /**
       * Set up the socket and the internal resources.
       *
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Object} options Options object
       * @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message size
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @private
       */
      setSocket(socket, head, options) {
        const receiver = new Receiver2({
          allowSynchronousEvents: options.allowSynchronousEvents,
          binaryType: this.binaryType,
          extensions: this._extensions,
          isServer: this._isServer,
          maxBufferedChunks: options.maxBufferedChunks,
          maxFragments: options.maxFragments,
          maxPayload: options.maxPayload,
          skipUTF8Validation: options.skipUTF8Validation
        });
        const sender = new Sender2(socket, this._extensions, options.generateMask);
        this._receiver = receiver;
        this._sender = sender;
        this._socket = socket;
        receiver[kWebSocket] = this;
        sender[kWebSocket] = this;
        socket[kWebSocket] = this;
        receiver.on("conclude", receiverOnConclude);
        receiver.on("drain", receiverOnDrain);
        receiver.on("error", receiverOnError);
        receiver.on("message", receiverOnMessage);
        receiver.on("ping", receiverOnPing);
        receiver.on("pong", receiverOnPong);
        sender.onerror = senderOnError;
        if (socket.setTimeout) socket.setTimeout(0);
        if (socket.setNoDelay) socket.setNoDelay();
        if (head.length > 0) socket.unshift(head);
        socket.on("close", socketOnClose);
        socket.on("data", socketOnData);
        socket.on("end", socketOnEnd);
        socket.on("error", socketOnError);
        this._readyState = _WebSocket.OPEN;
        this.emit("open");
      }
      /**
       * Emit the `'close'` event.
       *
       * @private
       */
      emitClose() {
        if (!this._socket) {
          this._readyState = _WebSocket.CLOSED;
          this.emit("close", this._closeCode, this._closeMessage);
          return;
        }
        if (this._extensions[PerMessageDeflate2.extensionName]) {
          this._extensions[PerMessageDeflate2.extensionName].cleanup();
        }
        this._receiver.removeAllListeners();
        this._readyState = _WebSocket.CLOSED;
        this.emit("close", this._closeCode, this._closeMessage);
      }
      /**
       * Start a closing handshake.
       *
       *          +----------+   +-----------+   +----------+
       *     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
       *    |     +----------+   +-----------+   +----------+     |
       *          +----------+   +-----------+         |
       * CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
       *          +----------+   +-----------+   |
       *    |           |                        |   +---+        |
       *                +------------------------+-->|fin| - - - -
       *    |         +---+                      |   +---+
       *     - - - - -|fin|<---------------------+
       *              +---+
       *
       * @param {Number} [code] Status code explaining why the connection is closing
       * @param {(String|Buffer)} [data] The reason why the connection is
       *     closing
       * @public
       */
      close(code, data) {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this.readyState === _WebSocket.CLOSING) {
          if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) {
            this._socket.end();
          }
          return;
        }
        this._sender.close(code, data, !this._isServer, (err) => {
          if (err) return;
          this._closeFrameSent = true;
          if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) {
            this._socket.end();
          }
        });
        this._readyState = _WebSocket.CLOSING;
        setCloseTimer(this);
      }
      /**
       * Pause the socket.
       *
       * @public
       */
      pause() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = true;
        this._socket.pause();
      }
      /**
       * Send a ping.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the ping is sent
       * @public
       */
      ping(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.ping(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Send a pong.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the pong is sent
       * @public
       */
      pong(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.pong(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Resume the socket.
       *
       * @public
       */
      resume() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = false;
        if (!this._receiver._writableState.needDrain) this._socket.resume();
      }
      /**
       * Send a data message.
       *
       * @param {*} data The message to send
       * @param {Object} [options] Options object
       * @param {Boolean} [options.binary] Specifies whether `data` is binary or
       *     text
       * @param {Boolean} [options.compress] Specifies whether or not to compress
       *     `data`
       * @param {Boolean} [options.fin=true] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when data is written out
       * @public
       */
      send(data, options, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof options === "function") {
          cb = options;
          options = {};
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        const opts = {
          binary: typeof data !== "string",
          mask: !this._isServer,
          compress: true,
          fin: true,
          ...options
        };
        if (!this._extensions[PerMessageDeflate2.extensionName]) {
          opts.compress = false;
        }
        this._sender.send(data || EMPTY_BUFFER, opts, cb);
      }
      /**
       * Forcibly close the connection.
       *
       * @public
       */
      terminate() {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this._socket) {
          this._readyState = _WebSocket.CLOSING;
          this._socket.destroy();
        }
      }
    };
    Object.defineProperty(WebSocket2, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2.prototype, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2.prototype, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    [
      "binaryType",
      "bufferedAmount",
      "extensions",
      "isPaused",
      "protocol",
      "readyState",
      "url"
    ].forEach((property) => {
      Object.defineProperty(WebSocket2.prototype, property, { enumerable: true });
    });
    ["open", "error", "close", "message"].forEach((method) => {
      Object.defineProperty(WebSocket2.prototype, `on${method}`, {
        enumerable: true,
        get() {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) return listener[kListener];
          }
          return null;
        },
        set(handler) {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) {
              this.removeListener(method, listener);
              break;
            }
          }
          if (typeof handler !== "function") return;
          this.addEventListener(method, handler, {
            [kForOnEventAttribute]: true
          });
        }
      });
    });
    WebSocket2.prototype.addEventListener = addEventListener;
    WebSocket2.prototype.removeEventListener = removeEventListener;
    module2.exports = WebSocket2;
    function initAsClient(websocket, address, protocols, options) {
      const opts = {
        allowSynchronousEvents: true,
        autoPong: true,
        closeTimeout: CLOSE_TIMEOUT,
        protocolVersion: protocolVersions[1],
        maxBufferedChunks: 256 * 1024,
        maxFragments: 16 * 1024,
        maxPayload: 100 * 1024 * 1024,
        maxPendingAutoPongs: 60,
        skipUTF8Validation: false,
        perMessageDeflate: true,
        followRedirects: false,
        maxRedirects: 10,
        ...options,
        socketPath: void 0,
        hostname: void 0,
        protocol: void 0,
        protocols: void 0,
        timeout: void 0,
        method: "GET",
        host: void 0,
        path: void 0,
        port: void 0
      };
      if (!protocolVersions.includes(opts.protocolVersion)) {
        throw new RangeError(
          `Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`
        );
      }
      let parsedUrl;
      if (address instanceof URL2) {
        parsedUrl = address;
      } else {
        try {
          parsedUrl = new URL2(address);
        } catch {
          throw new SyntaxError(`Invalid URL: ${address}`);
        }
      }
      if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
        parsedUrl = new URL2(parsedUrl);
        parsedUrl.protocol = parsedUrl.protocol === "http:" ? "ws:" : "wss:";
      }
      websocket._url = parsedUrl.href;
      const isSecure = parsedUrl.protocol === "wss:";
      const isIpcUrl = parsedUrl.protocol === "ws+unix:";
      let invalidUrlMessage;
      if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) {
        invalidUrlMessage = `The URL's protocol must be one of "ws:", "wss:", "http:", "https:", or "ws+unix:"`;
      } else if (isIpcUrl && !parsedUrl.pathname) {
        invalidUrlMessage = "The URL's pathname is empty";
      } else if (parsedUrl.hash) {
        invalidUrlMessage = "The URL contains a fragment identifier";
      }
      if (invalidUrlMessage) {
        const err = new SyntaxError(invalidUrlMessage);
        if (websocket._redirects === 0) {
          throw err;
        } else {
          emitErrorAndClose(websocket, err);
          return;
        }
      }
      const defaultPort = isSecure ? 443 : 80;
      const key = randomBytes(16).toString("base64");
      const request = isSecure ? https.request : http3.request;
      const protocolSet = /* @__PURE__ */ new Set();
      let perMessageDeflate;
      opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
      opts.defaultPort = opts.defaultPort || defaultPort;
      opts.port = parsedUrl.port || defaultPort;
      opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
      opts.headers = {
        ...opts.headers,
        "Sec-WebSocket-Version": opts.protocolVersion,
        "Sec-WebSocket-Key": key,
        Connection: "Upgrade",
        Upgrade: "websocket"
      };
      opts.path = parsedUrl.pathname + parsedUrl.search;
      opts.timeout = opts.handshakeTimeout;
      if (opts.perMessageDeflate) {
        perMessageDeflate = new PerMessageDeflate2({
          ...opts.perMessageDeflate,
          isServer: false,
          maxPayload: opts.maxPayload
        });
        opts.headers["Sec-WebSocket-Extensions"] = format({
          [PerMessageDeflate2.extensionName]: perMessageDeflate.offer()
        });
      }
      if (protocols.length) {
        for (const protocol of protocols) {
          if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) {
            throw new SyntaxError(
              "An invalid or duplicated subprotocol was specified"
            );
          }
          protocolSet.add(protocol);
        }
        opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
      }
      if (opts.origin) {
        if (opts.protocolVersion < 13) {
          opts.headers["Sec-WebSocket-Origin"] = opts.origin;
        } else {
          opts.headers.Origin = opts.origin;
        }
      }
      if (parsedUrl.username || parsedUrl.password) {
        const username = querystring.unescape(parsedUrl.username);
        const password = querystring.unescape(parsedUrl.password);
        opts.auth = `${username}:${password}`;
      }
      if (isIpcUrl) {
        const i = opts.path.indexOf(":");
        if (i === -1) {
          opts.socketPath = opts.path;
          opts.path = "";
        } else {
          opts.socketPath = opts.path.slice(0, i);
          opts.path = opts.path.slice(i + 1);
        }
      }
      let req;
      if (opts.followRedirects) {
        if (websocket._redirects === 0) {
          websocket._originalIpc = isIpcUrl;
          websocket._originalSecure = isSecure;
          websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
          const headers = options && options.headers;
          options = { ...options, headers: {} };
          if (headers) {
            for (const [key2, value] of Object.entries(headers)) {
              options.headers[key2.toLowerCase()] = value;
            }
          }
        } else if (websocket.listenerCount("redirect") === 0) {
          const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
          if (!isSameHost || websocket._originalSecure && !isSecure) {
            delete opts.headers.authorization;
            delete opts.headers.cookie;
            if (!isSameHost) delete opts.headers.host;
            opts.auth = void 0;
          }
        }
        if (opts.auth && !options.headers.authorization) {
          options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
        }
        try {
          req = websocket._req = request(opts);
        } catch (err) {
          if (websocket._redirects === 0) throw err;
          emitErrorAndClose(websocket, err);
          return;
        }
        if (websocket._redirects) {
          websocket.emit("redirect", websocket.url, req);
        }
      } else {
        req = websocket._req = request(opts);
      }
      if (opts.timeout) {
        req.on("timeout", () => {
          abortHandshake(websocket, req, "Opening handshake has timed out");
        });
      }
      req.on("error", (err) => {
        if (req === null || req[kAborted]) return;
        req = websocket._req = null;
        emitErrorAndClose(websocket, err);
      });
      req.on("response", (res) => {
        const location = res.headers.location;
        const statusCode = res.statusCode;
        if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
          if (++websocket._redirects > opts.maxRedirects) {
            abortHandshake(websocket, req, "Maximum redirects exceeded");
            return;
          }
          req.abort();
          let addr;
          try {
            addr = new URL2(location, address);
          } catch (e) {
            const err = new SyntaxError(`Invalid URL: ${location}`);
            emitErrorAndClose(websocket, err);
            return;
          }
          initAsClient(websocket, addr, protocols, options);
        } else if (!websocket.emit("unexpected-response", req, res)) {
          abortHandshake(
            websocket,
            req,
            `Unexpected server response: ${res.statusCode}`
          );
        }
      });
      req.on("upgrade", (res, socket, head) => {
        websocket.emit("upgrade", res);
        if (websocket.readyState !== WebSocket2.CONNECTING) return;
        req = websocket._req = null;
        const upgrade = res.headers.upgrade;
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          abortHandshake(websocket, socket, "Invalid Upgrade header");
          return;
        }
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        if (res.headers["sec-websocket-accept"] !== digest) {
          abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
          return;
        }
        const serverProt = res.headers["sec-websocket-protocol"];
        let protError;
        if (serverProt !== void 0) {
          if (!protocolSet.size) {
            protError = "Server sent a subprotocol but none was requested";
          } else if (!protocolSet.has(serverProt)) {
            protError = "Server sent an invalid subprotocol";
          }
        } else if (protocolSet.size) {
          protError = "Server sent no subprotocol";
        }
        if (protError) {
          abortHandshake(websocket, socket, protError);
          return;
        }
        if (serverProt) websocket._protocol = serverProt;
        const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
        if (secWebSocketExtensions !== void 0) {
          if (!perMessageDeflate) {
            const message = "Server sent a Sec-WebSocket-Extensions header but no extension was requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          let extensions;
          try {
            extensions = parse(secWebSocketExtensions);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          const extensionNames = Object.keys(extensions);
          if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate2.extensionName) {
            const message = "Server indicated an extension that was not requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          try {
            perMessageDeflate.accept(extensions[PerMessageDeflate2.extensionName]);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          websocket._extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
        }
        websocket.setSocket(socket, head, {
          allowSynchronousEvents: opts.allowSynchronousEvents,
          generateMask: opts.generateMask,
          maxBufferedChunks: opts.maxBufferedChunks,
          maxFragments: opts.maxFragments,
          maxPayload: opts.maxPayload,
          skipUTF8Validation: opts.skipUTF8Validation
        });
      });
      if (opts.finishRequest) {
        opts.finishRequest(req, websocket);
      } else {
        req.end();
      }
      return opts;
    }
    function emitErrorAndClose(websocket, err) {
      websocket._readyState = WebSocket2.CLOSING;
      websocket._errorEmitted = true;
      websocket.emit("error", err);
      websocket.emitClose();
    }
    function netConnect(options) {
      options.path = options.socketPath;
      return net.connect(options);
    }
    function tlsConnect(options) {
      options.path = void 0;
      if (!options.servername && options.servername !== "") {
        options.servername = net.isIP(options.host) ? "" : options.host;
      }
      return tls.connect(options);
    }
    function abortHandshake(websocket, stream, message) {
      websocket._readyState = WebSocket2.CLOSING;
      const err = new Error(message);
      Error.captureStackTrace(err, abortHandshake);
      if (stream.setHeader) {
        stream[kAborted] = true;
        stream.abort();
        if (stream.socket && !stream.socket.destroyed) {
          stream.socket.destroy();
        }
        process.nextTick(emitErrorAndClose, websocket, err);
      } else {
        stream.destroy(err);
        stream.once("error", websocket.emit.bind(websocket, "error"));
        stream.once("close", websocket.emitClose.bind(websocket));
      }
    }
    function sendAfterClose(websocket, data, cb) {
      if (data) {
        const length = isBlob(data) ? data.size : toBuffer(data).length;
        if (websocket._socket) websocket._sender._bufferedBytes += length;
        else websocket._bufferedAmount += length;
      }
      if (cb) {
        const err = new Error(
          `WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`
        );
        process.nextTick(cb, err);
      }
    }
    function receiverOnConclude(code, reason) {
      const websocket = this[kWebSocket];
      websocket._closeFrameReceived = true;
      websocket._closeCode = code;
      if (reason.length === 0) {
        websocket._closeMessage = EMPTY_BUFFER;
      } else {
        websocket._closeMessage = Buffer.allocUnsafeSlow(reason.length);
        websocket._closeMessage.set(reason);
      }
      if (websocket._socket[kWebSocket] === void 0) return;
      websocket._socket.removeListener("data", socketOnData);
      process.nextTick(resume, websocket._socket);
      if (code === 1005) websocket.close();
      else websocket.close(code, reason);
    }
    function receiverOnDrain() {
      const websocket = this[kWebSocket];
      if (!websocket.isPaused) websocket._socket.resume();
    }
    function receiverOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket._socket[kWebSocket] !== void 0) {
        websocket._socket.removeListener("data", socketOnData);
        process.nextTick(resume, websocket._socket);
        websocket.close(err[kStatusCode]);
      }
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function receiverOnFinish() {
      this[kWebSocket].emitClose();
    }
    function receiverOnMessage(data, isBinary) {
      this[kWebSocket].emit("message", data, isBinary);
    }
    function receiverOnPing(data) {
      const websocket = this[kWebSocket];
      if (websocket._autoPong && websocket.readyState === WebSocket2.OPEN) {
        if (websocket._maxPendingAutoPongs > 0 && websocket._pendingAutoPongs >= websocket._maxPendingAutoPongs) {
          websocket.terminate();
        } else {
          websocket._pendingAutoPongs++;
          websocket.pong(data, !this._isServer, websocket._autoPongComplete);
        }
      }
      websocket.emit("ping", data);
    }
    function autoPongComplete(websocket) {
      websocket._pendingAutoPongs--;
    }
    function receiverOnPong(data) {
      this[kWebSocket].emit("pong", data);
    }
    function resume(stream) {
      stream.resume();
    }
    function senderOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket.readyState === WebSocket2.CLOSED) return;
      if (websocket.readyState === WebSocket2.OPEN) {
        websocket._readyState = WebSocket2.CLOSING;
        setCloseTimer(websocket);
      }
      this._socket.end();
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function setCloseTimer(websocket) {
      websocket._closeTimer = setTimeout(
        websocket._socket.destroy.bind(websocket._socket),
        websocket._closeTimeout
      );
    }
    function socketOnClose() {
      const websocket = this[kWebSocket];
      this.removeListener("close", socketOnClose);
      this.removeListener("data", socketOnData);
      this.removeListener("end", socketOnEnd);
      websocket._readyState = WebSocket2.CLOSING;
      if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
        const chunk = this.read(this._readableState.length);
        websocket._receiver.write(chunk);
      }
      websocket._receiver.end();
      this[kWebSocket] = void 0;
      clearTimeout(websocket._closeTimer);
      if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) {
        websocket.emitClose();
      } else {
        websocket._receiver.on("error", receiverOnFinish);
        websocket._receiver.on("finish", receiverOnFinish);
      }
    }
    function socketOnData(chunk) {
      if (!this[kWebSocket]._receiver.write(chunk)) {
        this.pause();
      }
    }
    function socketOnEnd() {
      const websocket = this[kWebSocket];
      websocket._readyState = WebSocket2.CLOSING;
      websocket._receiver.end();
      this.end();
    }
    function socketOnError() {
      const websocket = this[kWebSocket];
      this.removeListener("error", socketOnError);
      this.on("error", NOOP);
      if (websocket) {
        websocket._readyState = WebSocket2.CLOSING;
        this.destroy();
      }
    }
  }
});

// node_modules/ws/lib/stream.js
var require_stream = __commonJS({
  "node_modules/ws/lib/stream.js"(exports2, module2) {
    "use strict";
    var WebSocket2 = require_websocket();
    var { Duplex } = require("stream");
    function emitClose(stream) {
      stream.emit("close");
    }
    function duplexOnEnd() {
      if (!this.destroyed && this._writableState.finished) {
        this.destroy();
      }
    }
    function duplexOnError(err) {
      this.removeListener("error", duplexOnError);
      this.destroy();
      if (this.listenerCount("error") === 0) {
        this.emit("error", err);
      }
    }
    function createWebSocketStream2(ws, options) {
      let terminateOnDestroy = true;
      const duplex = new Duplex({
        ...options,
        autoDestroy: false,
        emitClose: false,
        objectMode: false,
        writableObjectMode: false
      });
      ws.on("message", function message(msg, isBinary) {
        const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
        if (!duplex.push(data)) ws.pause();
      });
      ws.once("error", function error(err) {
        if (duplex.destroyed) return;
        terminateOnDestroy = false;
        duplex.destroy(err);
      });
      ws.once("close", function close() {
        if (duplex.destroyed) return;
        duplex.push(null);
      });
      duplex._destroy = function(err, callback) {
        if (ws.readyState === ws.CLOSED) {
          callback(err);
          process.nextTick(emitClose, duplex);
          return;
        }
        let called = false;
        ws.once("error", function error(err2) {
          called = true;
          callback(err2);
        });
        ws.once("close", function close() {
          if (!called) callback(err);
          process.nextTick(emitClose, duplex);
        });
        if (terminateOnDestroy) ws.terminate();
      };
      duplex._final = function(callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._final(callback);
          });
          return;
        }
        if (ws._socket === null) return;
        if (ws._socket._writableState.finished) {
          callback();
          if (duplex._readableState.endEmitted) duplex.destroy();
        } else {
          ws._socket.once("finish", function finish() {
            callback();
          });
          ws.close();
        }
      };
      duplex._read = function() {
        if (ws.isPaused) ws.resume();
      };
      duplex._write = function(chunk, encoding, callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._write(chunk, encoding, callback);
          });
          return;
        }
        ws.send(chunk, callback);
      };
      duplex.on("end", duplexOnEnd);
      duplex.on("error", duplexOnError);
      return duplex;
    }
    module2.exports = createWebSocketStream2;
  }
});

// node_modules/ws/lib/subprotocol.js
var require_subprotocol = __commonJS({
  "node_modules/ws/lib/subprotocol.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function parse(header) {
      const protocols = /* @__PURE__ */ new Set();
      let start = -1;
      let end = -1;
      let i = 0;
      for (i; i < header.length; i++) {
        const code = header.charCodeAt(i);
        if (end === -1 && tokenChars[code] === 1) {
          if (start === -1) start = i;
        } else if (i !== 0 && (code === 32 || code === 9)) {
          if (end === -1 && start !== -1) end = i;
        } else if (code === 44) {
          if (start === -1) {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
          if (end === -1) end = i;
          const protocol2 = header.slice(start, end);
          if (protocols.has(protocol2)) {
            throw new SyntaxError(`The "${protocol2}" subprotocol is duplicated`);
          }
          protocols.add(protocol2);
          start = end = -1;
        } else {
          throw new SyntaxError(`Unexpected character at index ${i}`);
        }
      }
      if (start === -1 || end !== -1) {
        throw new SyntaxError("Unexpected end of input");
      }
      const protocol = header.slice(start, i);
      if (protocols.has(protocol)) {
        throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
      }
      protocols.add(protocol);
      return protocols;
    }
    module2.exports = { parse };
  }
});

// node_modules/ws/lib/websocket-server.js
var require_websocket_server = __commonJS({
  "node_modules/ws/lib/websocket-server.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var http3 = require("http");
    var { Duplex } = require("stream");
    var { createHash } = require("crypto");
    var extension2 = require_extension();
    var PerMessageDeflate2 = require_permessage_deflate();
    var subprotocol2 = require_subprotocol();
    var WebSocket2 = require_websocket();
    var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
    var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
    var RUNNING = 0;
    var CLOSING = 1;
    var CLOSED = 2;
    var WebSocketServer2 = class extends EventEmitter {
      /**
       * Create a `WebSocketServer` instance.
       *
       * @param {Object} options Configuration options
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Boolean} [options.autoPong=true] Specifies whether or not to
       *     automatically send a pong in response to a ping
       * @param {Number} [options.backlog=511] The maximum length of the queue of
       *     pending connections
       * @param {Boolean} [options.clientTracking=true] Specifies whether or not to
       *     track clients
       * @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
       *     wait for the closing handshake to finish after `websocket.close()` is
       *     called
       * @param {Function} [options.handleProtocols] A hook to handle protocols
       * @param {String} [options.host] The hostname where to bind the server
       * @param {Number} [options.maxBufferedChunks=262144] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=16384] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=104857600] The maximum allowed message
       *     size
       * @param {Number} [options.maxPendingAutoPongs=60] The maximum number of
       *     pending automatic pongs
       * @param {Boolean} [options.noServer=false] Enable no server mode
       * @param {String} [options.path] Accept only connections matching this path
       * @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
       *     permessage-deflate
       * @param {Number} [options.port] The port where to bind the server
       * @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
       *     server to use
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @param {Function} [options.verifyClient] A hook to reject connections
       * @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
       *     class to use. It must be the `WebSocket` class or class that extends it
       * @param {Function} [callback] A listener for the `listening` event
       */
      constructor(options, callback) {
        super();
        options = {
          allowSynchronousEvents: true,
          autoPong: true,
          maxBufferedChunks: 256 * 1024,
          maxFragments: 16 * 1024,
          maxPayload: 100 * 1024 * 1024,
          maxPendingAutoPongs: 60,
          skipUTF8Validation: false,
          perMessageDeflate: false,
          handleProtocols: null,
          clientTracking: true,
          closeTimeout: CLOSE_TIMEOUT,
          verifyClient: null,
          noServer: false,
          backlog: null,
          // use default (511 as implemented in net.js)
          server: null,
          host: null,
          path: null,
          port: null,
          WebSocket: WebSocket2,
          ...options
        };
        if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) {
          throw new TypeError(
            'One and only one of the "port", "server", or "noServer" options must be specified'
          );
        }
        if (options.port != null) {
          this._server = http3.createServer((req, res) => {
            const body = http3.STATUS_CODES[426];
            res.writeHead(426, {
              "Content-Length": body.length,
              "Content-Type": "text/plain"
            });
            res.end(body);
          });
          this._server.listen(
            options.port,
            options.host,
            options.backlog,
            callback
          );
        } else if (options.server) {
          this._server = options.server;
        }
        if (this._server) {
          const emitConnection = this.emit.bind(this, "connection");
          this._removeListeners = addListeners(this._server, {
            listening: this.emit.bind(this, "listening"),
            error: this.emit.bind(this, "error"),
            upgrade: (req, socket, head) => {
              this.handleUpgrade(req, socket, head, emitConnection);
            }
          });
        }
        if (options.perMessageDeflate === true) options.perMessageDeflate = {};
        if (options.clientTracking) {
          this.clients = /* @__PURE__ */ new Set();
          this._shouldEmitClose = false;
        }
        this.options = options;
        this._state = RUNNING;
      }
      /**
       * Returns the bound address, the address family name, and port of the server
       * as reported by the operating system if listening on an IP socket.
       * If the server is listening on a pipe or UNIX domain socket, the name is
       * returned as a string.
       *
       * @return {(Object|String|null)} The address of the server
       * @public
       */
      address() {
        if (this.options.noServer) {
          throw new Error('The server is operating in "noServer" mode');
        }
        if (!this._server) return null;
        return this._server.address();
      }
      /**
       * Stop the server from accepting new connections and emit the `'close'` event
       * when all existing connections are closed.
       *
       * @param {Function} [cb] A one-time listener for the `'close'` event
       * @public
       */
      close(cb) {
        if (this._state === CLOSED) {
          if (cb) {
            this.once("close", () => {
              cb(new Error("The server is not running"));
            });
          }
          process.nextTick(emitClose, this);
          return;
        }
        if (cb) this.once("close", cb);
        if (this._state === CLOSING) return;
        this._state = CLOSING;
        if (this.options.noServer || this.options.server) {
          if (this._server) {
            this._removeListeners();
            this._removeListeners = this._server = null;
          }
          if (this.clients) {
            if (!this.clients.size) {
              process.nextTick(emitClose, this);
            } else {
              this._shouldEmitClose = true;
            }
          } else {
            process.nextTick(emitClose, this);
          }
        } else {
          const server = this._server;
          this._removeListeners();
          this._removeListeners = this._server = null;
          server.close(() => {
            emitClose(this);
          });
        }
      }
      /**
       * See if a given request should be handled by this server instance.
       *
       * @param {http.IncomingMessage} req Request object to inspect
       * @return {Boolean} `true` if the request is valid, else `false`
       * @public
       */
      shouldHandle(req) {
        if (this.options.path) {
          const index = req.url.indexOf("?");
          const pathname = index !== -1 ? req.url.slice(0, index) : req.url;
          if (pathname !== this.options.path) return false;
        }
        return true;
      }
      /**
       * Handle a HTTP Upgrade request.
       *
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @public
       */
      handleUpgrade(req, socket, head, cb) {
        socket.on("error", socketOnError);
        const key = req.headers["sec-websocket-key"];
        const upgrade = req.headers.upgrade;
        const version = req.headers["sec-websocket-version"];
        if (req.method !== "GET") {
          const message = "Invalid HTTP method";
          abortHandshakeOrEmitwsClientError(this, req, socket, 405, message);
          return;
        }
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          const message = "Invalid Upgrade header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (key === void 0 || !keyRegex.test(key)) {
          const message = "Missing or invalid Sec-WebSocket-Key header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (version !== "13" && version !== "8") {
          const message = "Missing or invalid Sec-WebSocket-Version header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message, {
            "Sec-WebSocket-Version": "13, 8"
          });
          return;
        }
        if (!this.shouldHandle(req)) {
          abortHandshake(socket, 400);
          return;
        }
        const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
        let protocols = /* @__PURE__ */ new Set();
        if (secWebSocketProtocol !== void 0) {
          try {
            protocols = subprotocol2.parse(secWebSocketProtocol);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Protocol header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
        const extensions = {};
        if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
          const perMessageDeflate = new PerMessageDeflate2({
            ...this.options.perMessageDeflate,
            isServer: true,
            maxPayload: this.options.maxPayload
          });
          try {
            const offers = extension2.parse(secWebSocketExtensions);
            if (offers[PerMessageDeflate2.extensionName]) {
              perMessageDeflate.accept(offers[PerMessageDeflate2.extensionName]);
              extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
            }
          } catch (err) {
            const message = "Invalid or unacceptable Sec-WebSocket-Extensions header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        if (this.options.verifyClient) {
          const info = {
            origin: req.headers[`${version === "8" ? "sec-websocket-origin" : "origin"}`],
            secure: !!(req.socket.authorized || req.socket.encrypted),
            req
          };
          if (this.options.verifyClient.length === 2) {
            this.options.verifyClient(info, (verified, code, message, headers) => {
              if (!verified) {
                return abortHandshake(socket, code || 401, message, headers);
              }
              this.completeUpgrade(
                extensions,
                key,
                protocols,
                req,
                socket,
                head,
                cb
              );
            });
            return;
          }
          if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
        }
        this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
      }
      /**
       * Upgrade the connection to WebSocket.
       *
       * @param {Object} extensions The accepted extensions
       * @param {String} key The value of the `Sec-WebSocket-Key` header
       * @param {Set} protocols The subprotocols
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @throws {Error} If called more than once with the same socket
       * @private
       */
      completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
        if (!socket.readable || !socket.writable) return socket.destroy();
        if (socket[kWebSocket]) {
          throw new Error(
            "server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration"
          );
        }
        if (this._state > RUNNING) return abortHandshake(socket, 503);
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        const headers = [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${digest}`
        ];
        const ws = new this.options.WebSocket(null, void 0, this.options);
        if (protocols.size) {
          const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
          if (protocol) {
            headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
            ws._protocol = protocol;
          }
        }
        if (extensions[PerMessageDeflate2.extensionName]) {
          const params = extensions[PerMessageDeflate2.extensionName].params;
          const value = extension2.format({
            [PerMessageDeflate2.extensionName]: [params]
          });
          headers.push(`Sec-WebSocket-Extensions: ${value}`);
          ws._extensions = extensions;
        }
        this.emit("headers", headers, req);
        socket.write(headers.concat("\r\n").join("\r\n"));
        socket.removeListener("error", socketOnError);
        ws.setSocket(socket, head, {
          allowSynchronousEvents: this.options.allowSynchronousEvents,
          maxBufferedChunks: this.options.maxBufferedChunks,
          maxFragments: this.options.maxFragments,
          maxPayload: this.options.maxPayload,
          skipUTF8Validation: this.options.skipUTF8Validation
        });
        if (this.clients) {
          this.clients.add(ws);
          ws.on("close", () => {
            this.clients.delete(ws);
            if (this._shouldEmitClose && !this.clients.size) {
              process.nextTick(emitClose, this);
            }
          });
        }
        cb(ws, req);
      }
    };
    module2.exports = WebSocketServer2;
    function addListeners(server, map) {
      for (const event of Object.keys(map)) server.on(event, map[event]);
      return function removeListeners() {
        for (const event of Object.keys(map)) {
          server.removeListener(event, map[event]);
        }
      };
    }
    function emitClose(server) {
      server._state = CLOSED;
      server.emit("close");
    }
    function socketOnError() {
      this.destroy();
    }
    function abortHandshake(socket, code, message, headers) {
      message = message || http3.STATUS_CODES[code];
      headers = {
        Connection: "close",
        "Content-Type": "text/html",
        "Content-Length": Buffer.byteLength(message),
        ...headers
      };
      socket.once("finish", socket.destroy);
      socket.end(
        `HTTP/1.1 ${code} ${http3.STATUS_CODES[code]}\r
` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message
      );
    }
    function abortHandshakeOrEmitwsClientError(server, req, socket, code, message, headers) {
      if (server.listenerCount("wsClientError")) {
        const err = new Error(message);
        Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
        server.emit("wsClientError", err, socket, req);
      } else {
        abortHandshake(socket, code, message, headers);
      }
    }
  }
});

// examples/plugins/onebotv11/src/main.ts
var main_exports = {};
__export(main_exports, {
  onLoad: () => onLoad,
  onUnload: () => onUnload
});
module.exports = __toCommonJS(main_exports);
var import_node_fs3 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);

// examples/plugins/onebotv11/src/config.ts
var DEFAULT_CONFIG = {
  accessToken: "",
  http: { enabled: true, host: "127.0.0.1", port: 3e3 },
  ws: { enabled: true, host: "127.0.0.1", port: 3001 },
  reverseWs: { enabled: false, url: "ws://127.0.0.1:8080/onebot/v11/ws", reconnectInterval: 5e3 },
  reverseHttp: { enabled: false, url: "http://127.0.0.1:8080/onebot/v11", secret: "" },
  heartbeatInterval: 3e4,
  reportSelfMessage: false,
  messageFormat: "array",
  emitRawEvents: false,
  debug: false
};
function obj(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function str(value, fallback) {
  return typeof value === "string" ? value : fallback;
}
function bool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}
function port(value, fallback) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 && number <= 65535 ? number : fallback;
}
function positive(value, fallback) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}
function httpUrl(value, fallback) {
  const candidate = str(value, fallback);
  try {
    const url = new URL(candidate);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
  }
  return fallback;
}
function wsUrl(value, fallback) {
  const candidate = str(value, fallback);
  try {
    const url = new URL(candidate);
    if (url.protocol === "ws:" || url.protocol === "wss:") return url.toString();
  } catch {
  }
  return fallback;
}
function normalizeConfig(raw) {
  const root = obj(raw);
  const http3 = obj(root.http);
  const ws = obj(root.ws);
  const reverseWs = obj(root.reverseWs);
  const reverseHttp = obj(root.reverseHttp);
  return {
    accessToken: str(root.accessToken, DEFAULT_CONFIG.accessToken),
    http: {
      enabled: bool(http3.enabled, DEFAULT_CONFIG.http.enabled),
      host: str(http3.host, DEFAULT_CONFIG.http.host) || "127.0.0.1",
      port: port(http3.port, DEFAULT_CONFIG.http.port)
    },
    ws: {
      enabled: bool(ws.enabled, DEFAULT_CONFIG.ws.enabled),
      host: str(ws.host, DEFAULT_CONFIG.ws.host) || "127.0.0.1",
      port: port(ws.port, DEFAULT_CONFIG.ws.port)
    },
    reverseWs: {
      enabled: bool(reverseWs.enabled, DEFAULT_CONFIG.reverseWs.enabled),
      url: wsUrl(reverseWs.url, DEFAULT_CONFIG.reverseWs.url),
      reconnectInterval: positive(reverseWs.reconnectInterval, DEFAULT_CONFIG.reverseWs.reconnectInterval)
    },
    reverseHttp: {
      enabled: bool(reverseHttp.enabled, DEFAULT_CONFIG.reverseHttp.enabled),
      url: httpUrl(reverseHttp.url, DEFAULT_CONFIG.reverseHttp.url),
      secret: str(reverseHttp.secret, DEFAULT_CONFIG.reverseHttp.secret)
    },
    heartbeatInterval: positive(root.heartbeatInterval, DEFAULT_CONFIG.heartbeatInterval),
    reportSelfMessage: bool(root.reportSelfMessage, DEFAULT_CONFIG.reportSelfMessage),
    messageFormat: root.messageFormat === "string" ? "string" : "array",
    emitRawEvents: bool(root.emitRawEvents, DEFAULT_CONFIG.emitRawEvents),
    debug: bool(root.debug, DEFAULT_CONFIG.debug)
  };
}
function publicConfig(config) {
  return JSON.parse(JSON.stringify(config));
}

// examples/plugins/onebotv11/src/qq/adapter.ts
var import_node_fs2 = __toESM(require("node:fs"), 1);

// examples/plugins/onebotv11/src/onebot/cq.ts
function escapeCQText(text2) {
  return String(text2).replace(/&/g, "&amp;").replace(/\[/g, "&#91;").replace(/\]/g, "&#93;").replace(/,/g, "&#44;");
}
function unescapeCQText(text2) {
  return String(text2).replace(/&#44;/g, ",").replace(/&#93;/g, "]").replace(/&#91;/g, "[").replace(/&amp;/g, "&");
}
function encodeCQ(segments) {
  return segments.map((segment) => {
    if (segment.type === "text") {
      return escapeCQText(String(segment.data.text ?? ""));
    }
    if (segment.type === "qq") return "[CQ:qq]";
    const values = Object.entries(segment.data).filter(([, value]) => value !== void 0 && value !== null && value !== "").map(([key, value]) => `${key}=${escapeCQText(String(value))}`).join(",");
    return `[CQ:${segment.type}${values ? `,${values}` : ""}]`;
  }).join("");
}
function parseCQData(raw) {
  const output = {};
  for (const part of raw.split(",")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    output[part.slice(0, index)] = unescapeCQText(part.slice(index + 1));
  }
  return output;
}
function decodeCQ(text2, autoEscape = false) {
  if (autoEscape) return [{ type: "text", data: { text: text2 } }];
  const segments = [];
  let offset = 0;
  const pattern = /\[CQ:([A-Za-z0-9_-]+)(?:,([^\]]*))?\]/g;
  for (const match of text2.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > offset) {
      segments.push({ type: "text", data: { text: unescapeCQText(text2.slice(offset, index)) } });
    }
    segments.push({ type: match[1] ?? "unknown", data: parseCQData(match[2] ?? "") });
    offset = index + match[0].length;
  }
  if (offset < text2.length) {
    segments.push({ type: "text", data: { text: unescapeCQText(text2.slice(offset)) } });
  }
  return segments.filter((segment) => segment.type !== "text" || String(segment.data.text ?? ""));
}
function normalizeMessage(message, autoEscape = false) {
  if (typeof message === "string") return decodeCQ(message, autoEscape);
  if (Array.isArray(message)) {
    const segments = [];
    for (const item of message) {
      if (!item || typeof item !== "object") continue;
      const value = item;
      if (typeof value.type !== "string") continue;
      segments.push({
        type: value.type,
        data: value.data && typeof value.data === "object" ? value.data : {}
      });
    }
    return segments;
  }
  if (message && typeof message === "object" && typeof message.type === "string") {
    const segment = message;
    return [{ type: segment.type, data: segment.data ?? {} }];
  }
  return [];
}

// examples/plugins/onebotv11/src/onebot/message-id.ts
var MessageIdStore = class {
  #next = 1;
  #byShort = /* @__PURE__ */ new Map();
  #byRaw = /* @__PURE__ */ new Map();
  #bySeq = /* @__PURE__ */ new Map();
  #limit;
  constructor(limit = 1e4) {
    this.#limit = limit;
  }
  register(peer, raw) {
    const rawKey = this.#rawKey(peer, raw.msgId);
    const existing = this.#byRaw.get(rawKey);
    if (existing) return existing;
    const shortId = this.#next++;
    const entry = { shortId, peer: { ...peer }, raw };
    this.#byShort.set(shortId, entry);
    this.#byRaw.set(rawKey, shortId);
    if (raw.msgSeq) this.#bySeq.set(this.#seqKey(peer, raw.msgSeq), shortId);
    this.#trim();
    return shortId;
  }
  registerSynthetic(peer, raw) {
    return this.register(peer, raw);
  }
  get(shortId) {
    return this.#byShort.get(Number(shortId));
  }
  byRaw(peer, msgId) {
    const shortId = this.#byRaw.get(this.#rawKey(peer, msgId));
    return shortId ? this.#byShort.get(shortId) : void 0;
  }
  bySeq(peer, seq) {
    const shortId = this.#bySeq.get(this.#seqKey(peer, seq));
    return shortId ? this.#byShort.get(shortId) : void 0;
  }
  #rawKey(peer, msgId) {
    return `${peer.chatType}:${peer.peerUid}:${msgId}`;
  }
  #seqKey(peer, seq) {
    return `${peer.chatType}:${peer.peerUid}:${seq}`;
  }
  #trim() {
    while (this.#byShort.size > this.#limit) {
      const oldest = this.#byShort.keys().next().value;
      if (oldest === void 0) return;
      const entry = this.#byShort.get(oldest);
      this.#byShort.delete(oldest);
      if (entry) {
        this.#byRaw.delete(this.#rawKey(entry.peer, entry.raw.msgId));
        if (entry.raw.msgSeq) this.#bySeq.delete(this.#seqKey(entry.peer, entry.raw.msgSeq));
      }
    }
  }
};

// examples/plugins/onebotv11/src/onebot/json-safe.ts
var MAX_DEPTH = 24;
var MAX_ARRAY = 1e4;
function toJsonSafe(value, depth = 0, seen = /* @__PURE__ */ new WeakSet()) {
  if (value === null || value === void 0) return value;
  const type = typeof value;
  if (type === "string" || type === "boolean") return value;
  if (type === "number") return Number.isFinite(value) ? value : String(value);
  if (type === "bigint") return { $bigint: value.toString() };
  if (type === "function" || type === "symbol") return void 0;
  if (depth >= MAX_DEPTH) return "[MaxDepth]";
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return { $buffer: Buffer.from(value).toString("base64") };
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const object = value;
  if (seen.has(object)) return "[Circular]";
  seen.add(object);
  try {
    if (value instanceof Map) {
      return {
        $map: [...value.entries()].slice(0, MAX_ARRAY).map(([key, entry]) => [toJsonSafe(key, depth + 1, seen), toJsonSafe(entry, depth + 1, seen)])
      };
    }
    if (value instanceof Set) {
      return { $set: [...value.values()].slice(0, MAX_ARRAY).map((entry) => toJsonSafe(entry, depth + 1, seen)) };
    }
    if (Array.isArray(value)) {
      return value.slice(0, MAX_ARRAY).map((entry) => toJsonSafe(entry, depth + 1, seen));
    }
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: value.stack };
    }
    const output = {};
    for (const key of Object.keys(value).slice(0, 500)) {
      const entry = toJsonSafe(value[key], depth + 1, seen);
      if (entry !== void 0) output[key] = entry;
    }
    return output;
  } finally {
    seen.delete(object);
  }
}
function reviveJson(value, depth = 0) {
  if (value === null || value === void 0) return value;
  if (depth >= MAX_DEPTH) throw new Error("\u53C2\u6570\u5D4C\u5957\u8FC7\u6DF1");
  if (Array.isArray(value)) return value.map((entry) => reviveJson(entry, depth + 1));
  if (typeof value !== "object") return value;
  const object = value;
  if (typeof object.$buffer === "string") return Buffer.from(object.$buffer, "base64");
  if (typeof object.$bigint === "string") return BigInt(object.$bigint);
  if (Array.isArray(object.$map)) {
    return new Map(object.$map.map((entry) => {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error("\u65E0\u6548\u7684 $map \u53C2\u6570");
      return [reviveJson(entry[0], depth + 1), reviveJson(entry[1], depth + 1)];
    }));
  }
  if (Array.isArray(object.$set)) {
    return new Set(object.$set.map((entry) => reviveJson(entry, depth + 1)));
  }
  const output = {};
  for (const [key, entry] of Object.entries(object)) output[key] = reviveJson(entry, depth + 1);
  return output;
}

// examples/plugins/onebotv11/src/qq/media.ts
var import_node_crypto = __toESM(require("node:crypto"), 1);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_node_url = require("node:url");

// examples/plugins/onebotv11/src/qq/types.ts
var ChatType = {
  C2C: 1,
  GROUP: 2,
  TEMP_C2C_FROM_GROUP: 100
};
var ElementType = {
  TEXT: 1,
  PIC: 2,
  FILE: 3,
  PTT: 4,
  VIDEO: 5,
  FACE: 6,
  REPLY: 7,
  GRAY_TIP: 8,
  ARK: 10,
  MFACE: 11,
  MULTI_FORWARD: 16
};
var AtType = {
  UNKNOWN: 0,
  ALL: 1,
  ONE: 2
};
var SendStatus = {
  FAILED: 0,
  SENDING: 1,
  SUCCESS: 2,
  SUCCESS_NOSEQ: 3
};

// examples/plugins/onebotv11/src/qq/media.ts
var MAX_MEDIA_BYTES = 50 * 1024 * 1024;
var PIC_TYPE_BY_EXT = {
  png: 1001,
  apng: 2001,
  jpg: 1e3,
  jpeg: 1e3,
  gif: 2e3,
  webp: 1002,
  bmp: 1005
};
function randomName(extension2) {
  return `pnt-${import_node_crypto.default.randomUUID()}${extension2 ? `.${extension2}` : ""}`;
}
function extensionFromName(name) {
  return import_node_path.default.extname(name).slice(1).toLowerCase();
}
function safeName(value) {
  return import_node_path.default.basename(value).replace(/[^\w.\-]+/g, "_").slice(0, 180) || "media";
}
function imageInfo(buffer) {
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    const apng = buffer.includes(Buffer.from("acTL"));
    return { ext: apng ? "apng" : "png", picType: apng ? 2001 : 1001, width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.subarray(0, 3).toString("ascii") === "GIF") {
    return { ext: "gif", picType: 2e3, width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 4 && buffer[0] === 255 && buffer[1] === 216) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 255) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker >= 192 && marker <= 195) {
        return {
          ext: "jpg",
          picType: PIC_TYPE_BY_EXT.jpg,
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7)
        };
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (!length) break;
      offset += 2 + length;
    }
    return { ext: "jpg", picType: PIC_TYPE_BY_EXT.jpg, width: 0, height: 0 };
  }
  if (buffer.length >= 30 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    const kind = buffer.subarray(12, 16).toString("ascii");
    if (kind === "VP8X") {
      return {
        ext: "webp",
        picType: PIC_TYPE_BY_EXT.webp,
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3)
      };
    }
    if (kind === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      return {
        ext: "webp",
        picType: PIC_TYPE_BY_EXT.webp,
        width: (bits & 16383) + 1,
        height: (bits >> 14 & 16383) + 1
      };
    }
    return { ext: "webp", picType: PIC_TYPE_BY_EXT.webp, width: 0, height: 0 };
  }
  if (buffer.length >= 26 && buffer.subarray(0, 2).toString("ascii") === "BM") {
    return {
      ext: "bmp",
      picType: PIC_TYPE_BY_EXT.bmp,
      width: Math.abs(buffer.readInt32LE(18)),
      height: Math.abs(buffer.readInt32LE(22))
    };
  }
  return null;
}
async function download(url, tempDir) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2e4);
  timer.unref?.();
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_MEDIA_BYTES) throw new Error("\u5A92\u4F53\u6587\u4EF6\u8D85\u8FC7 50 MiB");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_MEDIA_BYTES) throw new Error("\u5A92\u4F53\u6587\u4EF6\u8D85\u8FC7 50 MiB");
    const urlName = safeName(decodeURIComponent(new URL(url).pathname.split("/").pop() || "remote-media"));
    const filePath = import_node_path.default.join(tempDir, randomName(extensionFromName(urlName)));
    import_node_fs.default.mkdirSync(tempDir, { recursive: true, mode: 448 });
    import_node_fs.default.writeFileSync(filePath, buffer, { mode: 384 });
    return { filePath, fileName: urlName };
  } finally {
    clearTimeout(timer);
  }
}
async function resolveSource(data, tempDir) {
  const fileField = typeof data.file === "string" ? data.file : "";
  const urlField = typeof data.url === "string" ? data.url : "";
  const preferredName = typeof data.name === "string" && data.name ? safeName(data.name) : typeof data.file_name === "string" && data.file_name ? safeName(data.file_name) : "";
  if (fileField.startsWith("base64://") || fileField.startsWith("data:")) {
    const base64 = fileField.startsWith("data:") ? fileField.slice(fileField.indexOf(",") + 1) : fileField.slice("base64://".length);
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length > MAX_MEDIA_BYTES) throw new Error("\u5A92\u4F53\u6587\u4EF6\u8D85\u8FC7 50 MiB");
    const ext = extensionFromName(preferredName) || (imageInfo(buffer)?.ext ?? "bin");
    const fileName = preferredName || randomName(ext);
    const filePath = import_node_path.default.join(tempDir, randomName(ext));
    import_node_fs.default.mkdirSync(tempDir, { recursive: true, mode: 448 });
    import_node_fs.default.writeFileSync(filePath, buffer, { mode: 384 });
    return { filePath, fileName, isTemp: true };
  }
  const remote = fileField.startsWith("http://") || fileField.startsWith("https://") ? fileField : urlField.startsWith("http://") || urlField.startsWith("https://") ? urlField : "";
  if (remote) {
    const downloaded = await download(remote, tempDir);
    return {
      filePath: downloaded.filePath,
      fileName: preferredName || downloaded.fileName,
      isTemp: true
    };
  }
  let localPath = fileField || urlField;
  if (localPath.startsWith("file://")) localPath = (0, import_node_url.fileURLToPath)(localPath);
  if (!localPath || !import_node_path.default.isAbsolute(localPath)) {
    throw new Error("\u5A92\u4F53\u6765\u6E90\u5FC5\u987B\u662F http(s) URL\u3001base64://\u3001data: URL\u3001file:// \u6216\u7EDD\u5BF9\u6587\u4EF6\u8DEF\u5F84");
  }
  const stat = import_node_fs.default.statSync(localPath);
  if (!stat.isFile()) throw new Error(`\u5A92\u4F53\u8DEF\u5F84\u4E0D\u662F\u6587\u4EF6: ${localPath}`);
  if (stat.size > MAX_MEDIA_BYTES) throw new Error("\u5A92\u4F53\u6587\u4EF6\u8D85\u8FC7 50 MiB");
  return { filePath: localPath, fileName: preferredName || safeName(localPath), isTemp: false };
}
function mediaPathFor(context, source, elementType, elementSubType) {
  const md5 = import_node_crypto.default.createHash("md5").update(import_node_fs.default.readFileSync(source.filePath)).digest("hex");
  const getter = context.msgService.getRichMediaFilePathForGuild;
  if (typeof getter !== "function") throw new Error("QQ \u5F53\u524D\u7248\u672C\u4E0D\u652F\u6301\u6784\u5EFA\u5A92\u4F53\u53D1\u9001\u8DEF\u5F84");
  const mediaPath = getter.call(context.msgService, {
    md5HexStr: md5,
    fileName: source.fileName,
    elementType,
    elementSubType,
    thumbSize: 0,
    needCreate: true,
    downloadType: 1,
    file_uuid: ""
  });
  if (!mediaPath || typeof mediaPath !== "string") throw new Error("QQ \u672A\u8FD4\u56DE\u5A92\u4F53\u4FDD\u5B58\u8DEF\u5F84");
  import_node_fs.default.mkdirSync(import_node_path.default.dirname(mediaPath), { recursive: true });
  import_node_fs.default.copyFileSync(source.filePath, mediaPath);
  return mediaPath;
}
async function buildImageElement(context, data) {
  const source = await resolveSource(data, context.tempDir);
  try {
    const buffer = import_node_fs.default.readFileSync(source.filePath);
    const info = imageInfo(buffer);
    if (!info) throw new Error("\u65E0\u6CD5\u8BC6\u522B\u56FE\u7247\u683C\u5F0F\uFF08\u4EC5\u652F\u6301 PNG/JPEG/GIF/WebP/BMP\uFF09");
    const fileName = extensionFromName(source.fileName) === info.ext ? source.fileName : `${import_node_path.default.basename(source.fileName, import_node_path.default.extname(source.fileName))}.${info.ext}`;
    const withName = { ...source, fileName };
    const mediaPath = mediaPathFor(context, withName, ElementType.PIC, Number(data.sub_type ?? 0) || 0);
    return {
      elementType: ElementType.PIC,
      elementId: "",
      picElement: {
        md5HexStr: import_node_crypto.default.createHash("md5").update(buffer).digest("hex"),
        fileSize: String(buffer.length),
        picWidth: info.width,
        picHeight: info.height,
        fileName,
        sourcePath: mediaPath,
        original: true,
        picType: info.picType,
        picSubType: Number(data.sub_type ?? 0) || 0,
        fileUuid: "",
        fileSubId: "",
        thumbFileSize: 0,
        summary: String(data.summary ?? fileName)
      }
    };
  } finally {
    if (source.isTemp) import_node_fs.default.rmSync(source.filePath, { force: true });
  }
}
async function buildFileElement(context, data) {
  const source = await resolveSource(data, context.tempDir);
  try {
    const stat = import_node_fs.default.statSync(source.filePath);
    if (!stat.size) throw new Error("\u6587\u4EF6\u5927\u5C0F\u4E3A 0");
    const mediaPath = mediaPathFor(context, source, ElementType.FILE, 0);
    return {
      elementType: ElementType.FILE,
      elementId: "",
      fileElement: {
        fileName: source.fileName,
        folderId: String(data.folder_id ?? ""),
        filePath: mediaPath,
        fileSize: String(stat.size)
      }
    };
  } finally {
    if (source.isTemp) import_node_fs.default.rmSync(source.filePath, { force: true });
  }
}
function buildMarketFaceElement(data) {
  const packageId = String(data.emoji_package_id ?? data.package_id ?? "");
  const emojiId = String(data.emoji_id ?? data.id ?? "");
  if (!packageId || !emojiId) throw new Error("\u5546\u57CE\u8868\u60C5\u9700\u8981 emoji_package_id \u548C emoji_id");
  return {
    elementType: ElementType.MFACE,
    elementId: "",
    marketFaceElement: {
      emojiPackageId: packageId,
      emojiId,
      key: String(data.key ?? ""),
      faceName: String(data.summary ?? "[\u5546\u57CE\u8868\u60C5]")
    }
  };
}

// examples/plugins/onebotv11/src/qq/adapter.ts
var MAX_MEMBER_CACHE = 32;
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function withTimeout(promise, ms) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
        timer.unref?.();
      })
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function numberId(value) {
  const result = Number(value);
  return Number.isFinite(result) && result > 0 ? result : 0;
}
function secondsOf(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return Math.floor(Date.now() / 1e3);
  return number > 1e12 ? Math.floor(number / 1e3) : Math.floor(number);
}
function roleName(role) {
  if (role === 4) return "owner";
  if (role === 3) return "admin";
  if (role === 2) return "member";
  return void 0;
}
var QQAdapter = class {
  #session;
  #log;
  #options;
  #ids = new MessageIdStore();
  #pending = /* @__PURE__ */ new Map();
  #seen = /* @__PURE__ */ new Set();
  #memberCache = /* @__PURE__ */ new Map();
  #buddyRequests = /* @__PURE__ */ new Map();
  #groupNotifies = /* @__PURE__ */ new Map();
  #seenNotices = /* @__PURE__ */ new Set();
  #self;
  #listenerId = null;
  #buddyListenerId = null;
  #groupListenerId = null;
  #started = false;
  #stopped = false;
  #msgService = null;
  #buddyService = null;
  #groupService = null;
  constructor(session, self, logger, options) {
    this.#session = session;
    this.#self = self;
    this.#log = logger;
    this.#options = options;
    import_node_fs2.default.mkdirSync(options.tempDir, { recursive: true, mode: 448 });
  }
  get self() {
    return this.#self;
  }
  setRuntimeOptions(options) {
    if (typeof options.reportSelfMessage === "boolean") {
      this.#options.reportSelfMessage = options.reportSelfMessage;
    }
    if (options.messageFormat === "array" || options.messageFormat === "string") {
      this.#options.messageFormat = options.messageFormat;
    }
    if (typeof options.emitRawEvents === "boolean") {
      this.#options.emitRawEvents = options.emitRawEvents;
    }
  }
  async start() {
    if (this.#started) return;
    this.#started = true;
    const msgService = await this.#waitForMsgService();
    this.#msgService = msgService;
    const listener = {
      onRecvMsg: (messages) => {
        void this.#handleIncoming(messages).catch((error) => this.#log.warn("[onebot] incoming message failed", error));
      },
      onAddSendMsg: (message) => {
        void this.#handleSent([message]).catch((error) => this.#log.warn("[onebot] sent message failed", error));
      },
      onMsgInfoListUpdate: (messages) => {
        void this.#handleSent(messages).catch((error) => this.#log.warn("[onebot] message update failed", error));
      },
      onMsgRecall: (chatType, peerUid, msgSeq) => {
        void this.#handleRecall(chatType, peerUid, msgSeq).catch((error) => this.#log.warn("[onebot] recall failed", error));
      },
      onKickedOffLine: (info) => {
        const record = info && typeof info === "object" ? info : {};
        const text2 = [record.tipsTitle, record.tipsDesc].filter(Boolean).join(": ");
        this.#options.onOffline(text2 || "QQ \u5DF2\u79BB\u7EBF");
      }
    };
    this.#listenerId = msgService.addKernelMsgListener(listener);
    this.#log.info("[onebot] QQ message listener attached");
    this.#attachBuddyListener();
    this.#attachGroupListener();
    await this.#resolveNickname();
  }
  async stop() {
    if (this.#stopped) return;
    this.#stopped = true;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.#pending.clear();
    if (this.#msgService && this.#listenerId !== null) {
      try {
        this.#msgService.removeKernelMsgListener?.(this.#listenerId);
      } catch (error) {
        this.#log.debug("[onebot] remove message listener failed", error);
      }
    }
    if (this.#buddyService && this.#buddyListenerId !== null) {
      try {
        this.#buddyService.removeKernelBuddyListener?.(this.#buddyListenerId);
      } catch {
      }
    }
    if (this.#groupService && this.#groupListenerId !== null) {
      try {
        this.#groupService.removeKernelGroupListener?.(this.#groupListenerId);
      } catch {
      }
    }
    this.#listenerId = null;
    this.#buddyListenerId = null;
    this.#groupListenerId = null;
  }
  async resolveUinByUid(uid) {
    if (!uid) return "0";
    try {
      const result = await this.#session.getUixConvertService?.()?.getUin?.([uid]);
      const uin = result?.uinInfo?.get(uid);
      if (uin) return uin;
    } catch {
    }
    try {
      const service = this.#session.getGroupService?.();
      const result = await service?.getUinByUids?.([uid]);
      const uin = result?.uins?.get(uid);
      if (uin) return uin;
    } catch {
    }
    try {
      const profile = this.#session.getProfileService?.();
      const map = await Promise.resolve(profile?.getUinByUid?.("FriendsServiceImpl", [uid]));
      const uin = map?.get(uid);
      if (uin) return uin;
    } catch {
    }
    return "0";
  }
  async resolveUidByUin(uin) {
    const value = String(uin);
    if (!value || value === "0") throw new Error("\u65E0\u6548\u7684 QQ \u53F7");
    try {
      const result = await this.#session.getUixConvertService?.()?.getUid?.([value]);
      const uid = result?.uidInfo?.get(value);
      if (uid) return uid;
    } catch {
    }
    try {
      const result = await this.#session.getGroupService?.()?.getUidByUins?.([value]);
      const uid = result?.uids?.get(value);
      if (uid) return uid;
    } catch {
    }
    try {
      const profile = this.#session.getProfileService?.();
      const map = await Promise.resolve(profile?.getUidByUin?.("FriendsServiceImpl", [value]));
      const uid = map?.get(value);
      if (uid) return uid;
    } catch {
    }
    throw new Error(`\u65E0\u6CD5\u89E3\u6790 QQ ${value} \u7684 UID`);
  }
  async sendMessage(peer, segments) {
    const elements = await this.#buildElements(peer, segments);
    if (!elements.length) throw new Error("\u6D88\u606F\u4E3A\u7A7A");
    return this.#sendElements(peer, elements);
  }
  async sendRawMessage(peer, rawElements) {
    if (!Array.isArray(rawElements) || !rawElements.length) throw new Error("elements \u4E0D\u80FD\u4E3A\u7A7A");
    const elements = rawElements.map((item) => reviveJson(item));
    for (const element of elements) {
      if (!element || typeof element !== "object" || typeof element.elementType !== "number") {
        throw new Error("\u6BCF\u4E2A\u539F\u59CB QQ \u6D88\u606F\u5143\u7D20\u90FD\u5FC5\u987B\u5305\u542B\u6570\u5B57 elementType");
      }
    }
    return this.#sendElements(peer, elements);
  }
  async callQQService(serviceName, method, args) {
    const aliases = {
      uix: "getUixConvertService",
      msf: "getMSFService",
      richmedia: "getRichMediaService",
      recent: "getRecentContactService",
      recentcontact: "getRecentContactService",
      file: "getFileAssistantService",
      fileassistant: "getFileAssistantService",
      online: "getOnlineStatusService",
      onlinestatus: "getOnlineStatusService",
      profilelike: "getProfileLikeService",
      node: "getNodeMiscService",
      nodemisc: "getNodeMiscService"
    };
    const normalized = serviceName.toLowerCase();
    const getterName = aliases[normalized] ?? (serviceName.startsWith("get") && serviceName.endsWith("Service") ? serviceName : `get${serviceName.charAt(0).toUpperCase()}${serviceName.slice(1)}Service`);
    if (!/^get[A-Za-z0-9_]+Service$/.test(getterName)) throw new Error("\u65E0\u6548\u7684 QQ service \u540D\u79F0");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(method) || method === "constructor" || method === "__proto__") {
      throw new Error("\u65E0\u6548\u7684 QQ service \u65B9\u6CD5\u540D");
    }
    const getter = this.#session[getterName];
    if (typeof getter !== "function") throw new Error(`QQ service \u4E0D\u5B58\u5728: ${getterName}`);
    const service = getter.call(this.#session);
    if (!service || typeof service !== "object" && typeof service !== "function") {
      throw new Error(`QQ service \u672A\u521D\u59CB\u5316: ${getterName}`);
    }
    const fn = service[method];
    if (typeof fn !== "function") throw new Error(`${getterName}.${method} \u4E0D\u5B58\u5728`);
    const revivedArgs = reviveJson(args);
    if (!Array.isArray(revivedArgs)) throw new Error("args \u5FC5\u987B\u662F\u6570\u7EC4");
    const result = await Promise.resolve(
      Reflect.apply(fn, service, revivedArgs)
    );
    return toJsonSafe(result);
  }
  listQQServices() {
    const output = {};
    const getters = /* @__PURE__ */ new Set();
    let sessionCursor = this.#session;
    while (sessionCursor && sessionCursor !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(sessionCursor)) {
        if (/^get[A-Za-z0-9_]+Service$/.test(name)) getters.add(name);
      }
      sessionCursor = Object.getPrototypeOf(sessionCursor);
    }
    for (const key of getters) {
      try {
        const service = this.#session[key];
        if (typeof service !== "function") continue;
        const instance = service.call(this.#session);
        if (!instance) {
          output[key] = [];
          continue;
        }
        const methods = /* @__PURE__ */ new Set();
        let cursor = instance;
        while (cursor && cursor !== Object.prototype) {
          for (const name of Object.getOwnPropertyNames(cursor)) {
            if (name === "constructor") continue;
            const value = cursor[name];
            if (typeof value === "function") methods.add(name);
          }
          cursor = Object.getPrototypeOf(cursor);
          if (methods.size > 500) break;
        }
        output[key] = [...methods].sort();
      } catch {
        output[key] = [];
      }
    }
    return output;
  }
  async getGroupInfo(groupId) {
    const groups = await this.getGroupList(true);
    const group = groups.find((item) => Number(item.group_id) === Number(groupId));
    if (!group) throw new Error("\u7FA4\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u89C1");
    return group;
  }
  async setGroupAdmin(groupId, userId, enable) {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyMemberRole) throw new Error("QQ \u7FA4\u7BA1\u7406\u5458\u63A5\u53E3\u4E0D\u53EF\u7528");
    const uid = await this.resolveUidByUin(userId);
    await Promise.resolve(service.modifyMemberRole(groupId, uid, enable ? 3 : 2));
  }
  async leaveGroup(groupId, dismiss) {
    const service = this.#session.getGroupService?.();
    if (dismiss) {
      if (!service?.destroyGroup) throw new Error("QQ \u89E3\u6563\u7FA4\u63A5\u53E3\u4E0D\u53EF\u7528");
      const result2 = await service.destroyGroup(groupId);
      if (result2?.result !== 0) throw new Error(result2?.errMsg || "\u89E3\u6563\u7FA4\u5931\u8D25");
      return;
    }
    if (!service?.quitGroup) throw new Error("QQ \u9000\u7FA4\u63A5\u53E3\u4E0D\u53EF\u7528");
    const result = await service.quitGroup(groupId);
    if (result?.result !== 0) throw new Error(result?.errMsg || "\u9000\u7FA4\u5931\u8D25");
  }
  async requestFriend(flag, approve, remark) {
    const service = this.#buddyService ?? this.#session.getBuddyService?.();
    if (!service?.approvalFriendRequest) throw new Error("QQ \u597D\u53CB\u8BF7\u6C42\u63A5\u53E3\u4E0D\u53EF\u7528");
    const request = this.#buddyRequests.get(flag) ?? (await service.getBuddyReq?.().catch(() => null))?.buddyReqs?.find(
      (item) => String(item.reqTime) === flag || item.friendUid === flag
    );
    if (!request) throw new Error("\u597D\u53CB\u8BF7\u6C42\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F");
    await service.approvalFriendRequest({
      friendUid: request.friendUid,
      reqTime: String(request.reqTime),
      accept: approve
    });
    if (approve && remark) service.setBuddyRemark?.(request.friendUid, remark);
    this.#buddyRequests.delete(flag);
  }
  async requestGroup(flag, approve, reason = " ") {
    const service = this.#groupService ?? this.#session.getGroupService?.();
    if (!service?.operateSysNotify) throw new Error("QQ \u7FA4\u8BF7\u6C42\u63A5\u53E3\u4E0D\u53EF\u7528");
    const notify = this.#groupNotifies.get(flag);
    if (!notify) throw new Error("\u7FA4\u8BF7\u6C42\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F");
    const result = await service.operateSysNotify(false, {
      operateType: approve ? 1 : 2,
      targetMsg: {
        seq: notify.seq,
        type: notify.type,
        groupCode: notify.group.groupCode,
        postscript: reason || " "
      }
    });
    if (result?.result !== 0) throw new Error(result?.errMsg || "\u5904\u7406\u7FA4\u8BF7\u6C42\u5931\u8D25");
    this.#groupNotifies.delete(flag);
  }
  async recall(shortId) {
    const entry = this.#ids.get(shortId);
    if (!entry) throw new Error("\u6D88\u606F\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F");
    const service = this.#msgService ?? this.#session.getMsgService?.();
    if (!service?.recallMsg) throw new Error("QQ \u64A4\u56DE\u63A5\u53E3\u4E0D\u53EF\u7528");
    const result = await service.recallMsg(entry.peer, [entry.raw.msgId]);
    if (result && typeof result.result === "number" && result.result !== 0) {
      throw new Error(result.errMsg || `\u64A4\u56DE\u5931\u8D25 (${result.result})`);
    }
  }
  async getMessage(shortId) {
    const entry = this.#ids.get(shortId);
    if (!entry) return null;
    const raw = entry.raw;
    const peer = entry.peer;
    const segments = await this.#convertElements(raw, peer);
    const rawMessage = encodeCQ(segments);
    const group = raw.chatType === ChatType.GROUP;
    return {
      time: Number(raw.msgTime) || 0,
      message_type: group ? "group" : "private",
      message_id: entry.shortId,
      real_id: entry.shortId,
      message_seq: entry.shortId,
      user_id: numberId(raw.senderUin),
      raw_message: rawMessage,
      font: 14,
      message: this.#options.messageFormat === "string" ? rawMessage : segments,
      message_format: this.#options.messageFormat,
      sender: {
        user_id: numberId(raw.senderUin),
        nickname: raw.sendNickName ?? "",
        card: raw.sendMemberName ?? ""
      },
      ...group ? { group_id: numberId(raw.peerUin || raw.peerUid), group_name: raw.peerName ?? "" } : {}
    };
  }
  async getFriendList() {
    const buddy = this.#session.getBuddyService?.();
    if (!buddy) return [];
    let categories = [];
    try {
      const result = buddy.getBuddyListV2 ? await buddy.getBuddyListV2("0", true, 0) : [];
      categories = result?.data ?? [];
    } catch {
      try {
        const result = buddy.getBuddyListV2 ? await buddy.getBuddyListV2("0", 0) : [];
        categories = result?.data ?? [];
      } catch (error) {
        this.#log.warn("[onebot] getBuddyListV2 failed", error);
      }
    }
    const uids = [...new Set(categories.flatMap((category) => category.buddyUids ?? []))];
    if (!uids.length) return [];
    const profileService = this.#session.getProfileService?.();
    let profiles = null;
    try {
      profiles = await withTimeout(Promise.resolve(profileService?.getCoreAndBaseInfo?.("nodeStore", uids)), 3e3) ?? null;
    } catch {
      profiles = null;
    }
    let uinMap;
    try {
      const missing = uids.filter((uid) => !profiles?.get(uid)?.coreInfo?.uin);
      if (missing.length) {
        const converted = await this.#session.getUixConvertService?.()?.getUin?.(missing);
        uinMap = converted?.uinInfo;
      }
    } catch {
      uinMap = void 0;
    }
    const users = [];
    for (const uid of uids) {
      const profile = profiles?.get(uid);
      const uin = profile?.coreInfo?.uin ?? uinMap?.get(uid);
      if (!uin) continue;
      users.push({
        user_id: numberId(uin),
        nickname: profile?.coreInfo?.nick ?? "",
        remark: profile?.coreInfo?.remark ?? ""
      });
    }
    return users;
  }
  async getGroupList(force = false) {
    const service = this.#session.getGroupService?.();
    if (!service?.getGroupList) return [];
    const groups = await this.#waitGroupList(service, force);
    return groups.map((group) => ({
      group_id: numberId(group.groupCode),
      group_name: group.groupName ?? "",
      group_remark: group.remarkName ?? "",
      member_count: Number(group.memberCount ?? 0),
      max_member_count: Number(group.maxMember ?? 0),
      group_all_shut: Number(group.groupShutupExpireTime ?? 0) > 0 ? -1 : 0
    }));
  }
  async getGroupMemberList(groupId, force = false) {
    const members = await this.#loadGroupMembers(String(groupId), force);
    return [...members.values()].map((member) => this.#groupMemberPayload(member, String(groupId))).filter((member) => numberId(member.user_id) > 0);
  }
  async getGroupMemberInfo(groupId, userId) {
    const members = await this.#loadGroupMembers(String(groupId), true);
    const wanted = String(userId);
    const member = [...members.values()].find((item) => String(item.uin) === wanted || String(item.uid) === wanted);
    if (!member) throw new Error("\u7FA4\u6210\u5458\u4E0D\u5B58\u5728");
    return this.#groupMemberPayload(member, String(groupId));
  }
  async getStrangerInfo(userId) {
    const uin = String(userId);
    const uid = await this.resolveUidByUin(uin);
    const profileService = this.#session.getProfileService?.();
    try {
      const detail = await withTimeout(Promise.resolve(profileService?.getUserDetailInfo?.(uid)), 4e3);
      if (detail) {
        return { user_id: numberId(uin), nickname: detail.nick ?? "" };
      }
    } catch {
    }
    return { user_id: numberId(uin), nickname: "" };
  }
  async setGroupBan(groupId, userId, duration) {
    const service = this.#session.getGroupService?.();
    if (!service?.setMemberShutUp) throw new Error("QQ \u7FA4\u7981\u8A00\u63A5\u53E3\u4E0D\u53EF\u7528");
    const uid = await this.resolveUidByUin(userId);
    const result = await service.setMemberShutUp(groupId, [{ uid, timeStamp: Math.max(0, duration) }]);
    if (result?.result !== 0) throw new Error(result?.errMsg || "\u7981\u8A00\u5931\u8D25");
  }
  async setGroupWholeBan(groupId, enable) {
    const service = this.#session.getGroupService?.();
    if (!service?.setGroupShutUp) throw new Error("QQ \u5168\u5458\u7981\u8A00\u63A5\u53E3\u4E0D\u53EF\u7528");
    const result = await service.setGroupShutUp(groupId, enable);
    if (result?.result !== 0) throw new Error(result?.errMsg || "\u5168\u5458\u7981\u8A00\u5931\u8D25");
  }
  async kickGroupMember(groupId, userId, rejectForever) {
    const service = this.#session.getGroupService?.();
    if (!service?.kickMember) throw new Error("QQ \u8E22\u4EBA\u63A5\u53E3\u4E0D\u53EF\u7528");
    const uid = await this.resolveUidByUin(userId);
    await service.kickMember(groupId, [uid], rejectForever, "");
  }
  async setGroupCard(groupId, userId, card) {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyMemberCardName) throw new Error("QQ \u7FA4\u540D\u7247\u63A5\u53E3\u4E0D\u53EF\u7528");
    const uid = await this.resolveUidByUin(userId);
    await service.modifyMemberCardName(groupId, uid, card);
  }
  async setGroupName(groupId, name) {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyGroupName) throw new Error("QQ \u7FA4\u540D\u79F0\u63A5\u53E3\u4E0D\u53EF\u7528");
    let result = await service.modifyGroupName(groupId, name);
    if (result?.result === 1287) result = await service.modifyGroupName(groupId, name, true);
    if (result?.result !== 0) throw new Error(result?.errMsg || "\u4FEE\u6539\u7FA4\u540D\u5931\u8D25");
  }
  async #waitForMsgService() {
    for (let i = 0; i < 60; i += 1) {
      const service = this.#session.getMsgService?.();
      if (service?.addKernelMsgListener) return service;
      await sleep(500);
    }
    throw new Error("\u7B49\u5F85 QQ \u6D88\u606F\u670D\u52A1\u8D85\u65F6");
  }
  async #resolveNickname() {
    const profile = this.#session.getProfileService?.();
    try {
      const detail = await withTimeout(Promise.resolve(profile?.getUserDetailInfo?.(this.#self.uid)), 3e3);
      const nickname = detail?.nick ?? detail?.coreInfo?.nick ?? detail?.simpleInfo?.coreInfo?.nick ?? detail?.commonExt?.nick;
      if (typeof nickname === "string" && nickname) this.#self = { ...this.#self, nick: nickname };
    } catch {
    }
  }
  #attachBuddyListener() {
    const service = this.#session.getBuddyService?.();
    if (!service?.addKernelBuddyListener) return;
    this.#buddyService = service;
    try {
      this.#buddyListenerId = service.addKernelBuddyListener({
        onBuddyReqChange: (notify) => {
          void this.#handleBuddyRequests(notify).catch((error) => this.#log.warn("[onebot] buddy request event failed", error));
        }
      });
    } catch (error) {
      this.#log.warn("[onebot] unable to attach buddy listener", error);
    }
  }
  #attachGroupListener() {
    const service = this.#session.getGroupService?.();
    if (!service?.addKernelGroupListener) return;
    this.#groupService = service;
    try {
      this.#groupListenerId = service.addKernelGroupListener({
        onGroupNotifiesUpdated: (_doubt, notifies) => {
          void this.#handleGroupNotifies(notifies).catch((error) => this.#log.warn("[onebot] group notify event failed", error));
        },
        onGroupSingleScreenNotifies: (_doubt, _seq, notifies) => {
          void this.#handleGroupNotifies(notifies).catch((error) => this.#log.warn("[onebot] group notify event failed", error));
        }
      });
    } catch (error) {
      this.#log.warn("[onebot] unable to attach group listener", error);
    }
  }
  async #handleBuddyRequests(notify) {
    if (!notify || typeof notify !== "object") return;
    const record = notify;
    const requests = Array.isArray(record.buddyReqs) ? record.buddyReqs : [];
    for (const request of requests) {
      if (!request?.friendUid || request.isInitiator || request.isDecide) continue;
      const flag = String(request.reqTime ?? request.friendUid);
      if (this.#buddyRequests.has(flag)) continue;
      this.#buddyRequests.set(flag, request);
      const userId = numberId(await this.resolveUinByUid(request.friendUid));
      if (!userId) continue;
      this.#options.onEvent({
        time: secondsOf(request.reqTime),
        self_id: numberId(this.#self.uin),
        post_type: "request",
        request_type: "friend",
        user_id: userId,
        comment: String(request.extWords ?? ""),
        flag
      });
    }
  }
  async #handleGroupNotifies(notifies) {
    if (!Array.isArray(notifies)) return;
    for (const notify of notifies) {
      if (!notify || !notify.seq) continue;
      const key = `${notify.seq}:${notify.type}:${notify.status}`;
      if (this.#seenNotices.has(key)) continue;
      this.#seenNotices.add(key);
      if (this.#seenNotices.size > 5e3) {
        const first = this.#seenNotices.values().next().value;
        if (first) this.#seenNotices.delete(first);
      }
      this.#groupNotifies.set(String(notify.seq), notify);
      const groupId = numberId(notify.group?.groupCode);
      const groupName = notify.group?.groupName ?? "";
      const targetUin = numberId(await this.resolveUinByUid(notify.user1?.uid ?? ""));
      const operatorUin = numberId(await this.resolveUinByUid(notify.user2?.uid ?? ""));
      const time = secondsOf(notify.actionTime);
      const base = {
        time,
        self_id: numberId(this.#self.uin),
        post_type: "notice",
        group_id: groupId,
        user_id: targetUin,
        operator_id: operatorUin
      };
      if ((notify.type === 5 || notify.type === 7) && notify.status === 1) {
        this.#options.onEvent({
          time,
          self_id: numberId(this.#self.uin),
          post_type: "request",
          request_type: "group",
          sub_type: notify.type === 7 ? "add" : "invite",
          group_id: groupId,
          user_id: targetUin,
          comment: String(notify.postscript ?? ""),
          flag: String(notify.seq)
        });
        continue;
      }
      if (notify.type === 8 || notify.type === 12 || notify.type === 13) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_admin",
          sub_type: notify.type === 8 ? "set" : "unset"
        });
      } else if (notify.type === 9 || notify.type === 10 || notify.type === 11) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_decrease",
          sub_type: notify.type === 11 ? "leave" : "kick"
        });
      } else if (notify.type === 4 || notify.type === 6) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_increase",
          sub_type: "approve"
        });
      } else if (this.#options.emitRawEvents) {
        this.#options.onEvent({
          time,
          self_id: numberId(this.#self.uin),
          post_type: "notice",
          notice_type: "group_notify",
          group_id: groupId,
          group_name: groupName,
          raw: toJsonSafe(notify)
        });
      }
    }
  }
  async #sendElements(peer, elements) {
    const msgService = this.#msgService ?? this.#session.getMsgService?.();
    if (!msgService) throw new Error("QQ \u6D88\u606F\u670D\u52A1\u5C1A\u672A\u5C31\u7EEA");
    const chatType = peer.chatType;
    const time = String(this.#session.getMSFService?.()?.getServerTime?.() ?? Math.floor(Date.now() / 1e3));
    const tag = msgService.generateMsgUniqueId?.(chatType, time) ?? `pnt-${Date.now()}-${Math.random()}`;
    const sendPeer = { ...peer, guildId: tag };
    const pending = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#pending.delete(tag);
        resolve(null);
      }, 8e3);
      timer.unref?.();
      this.#pending.set(tag, { resolve, timer });
    });
    const result = await Promise.resolve(msgService.sendMsg("0", sendPeer, elements, /* @__PURE__ */ new Map()));
    if (result && typeof result.result === "number" && result.result !== 0) {
      this.#cancelPending(tag);
      throw new Error(result.errMsg || `\u53D1\u9001\u5931\u8D25 (${result.result})`);
    }
    const raw = await pending;
    if (!raw || !raw.msgId) return { message_id: this.#syntheticId(peer) };
    const shortId = this.#ids.register(peer, raw);
    if (this.#options.reportSelfMessage) await this.#emitRaw(raw, peer, "message_sent");
    return { message_id: shortId };
  }
  #syntheticId(peer) {
    return this.#ids.registerSynthetic(peer, {
      msgId: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      msgSeq: "",
      msgTime: String(Math.floor(Date.now() / 1e3)),
      chatType: peer.chatType,
      peerUid: peer.peerUid,
      senderUid: this.#self.uid,
      senderUin: this.#self.uin,
      guildId: ""
    });
  }
  #cancelPending(tag) {
    const item = this.#pending.get(tag);
    if (!item) return;
    clearTimeout(item.timer);
    this.#pending.delete(tag);
    item.resolve(null);
  }
  #takePendingRaw(raw) {
    const tag = raw.guildId;
    if (!tag) return false;
    const pending = this.#pending.get(tag);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.#pending.delete(tag);
    pending.resolve(raw);
    return true;
  }
  async #handleSent(messages) {
    for (const message of messages) {
      this.#takePendingRaw(message);
      if (!this.#options.reportSelfMessage) continue;
      if (String(message.senderUin) !== String(this.#self.uin)) continue;
      const sendStatus = Number(message.sendStatus);
      if (sendStatus !== SendStatus.SUCCESS && sendStatus !== SendStatus.SUCCESS_NOSEQ && sendStatus !== SendStatus.SENDING) continue;
      const peer = { chatType: message.chatType, peerUid: message.peerUid, guildId: "" };
      await this.#emitRaw(message, peer, "message_sent");
    }
  }
  async #handleIncoming(messages) {
    for (const message of messages) {
      if (!message || typeof message !== "object") continue;
      if (String(message.senderUin) === String(this.#self.uin)) continue;
      const peer = { chatType: message.chatType, peerUid: message.peerUid, guildId: "" };
      await this.#emitRaw(message, peer, "message");
    }
  }
  async #emitRaw(message, peer, postType) {
    if (![ChatType.C2C, ChatType.GROUP, ChatType.TEMP_C2C_FROM_GROUP].includes(message.chatType)) {
      return;
    }
    const dedupKey = `${postType}:${peer.chatType}:${peer.peerUid}:${message.msgId}`;
    if (this.#seen.has(dedupKey)) return;
    this.#seen.add(dedupKey);
    if (this.#seen.size > 5e3) {
      const first = this.#seen.values().next().value;
      if (first) this.#seen.delete(first);
    }
    const shortId = this.#ids.register(peer, message);
    let senderUin = message.senderUin;
    if (!senderUin || senderUin === "0") senderUin = await this.resolveUinByUid(message.senderUid);
    if (this.#options.emitRawEvents) {
      this.#options.onEvent({
        time: secondsOf(message.msgTime),
        self_id: numberId(this.#self.uin),
        post_type: "qq_raw",
        sub_type: postType,
        raw: toJsonSafe(message)
      });
    }
    const group = message.chatType === ChatType.GROUP;
    if (group && postType === "message") {
      const fileElement = (message.elements ?? []).find((element) => element.fileElement)?.fileElement;
      if (fileElement) {
        const uploadKey = `group_upload:${message.peerUid}:${message.msgId}`;
        if (!this.#seenNotices.has(uploadKey)) {
          this.#seenNotices.add(uploadKey);
          this.#options.onEvent({
            time: secondsOf(message.msgTime),
            self_id: numberId(this.#self.uin),
            post_type: "notice",
            notice_type: "group_upload",
            group_id: numberId(message.peerUin || message.peerUid),
            user_id: numberId(senderUin),
            file: {
              id: fileElement.fileUuid ?? "",
              name: fileElement.fileName ?? "",
              size: Number(fileElement.fileSize ?? 0),
              busid: 0,
              ...fileElement.filePath ? { path: fileElement.filePath } : {}
            }
          });
        }
      }
    }
    const segments = await this.#convertElements(message, peer);
    const rawMessage = encodeCQ(segments);
    const event = {
      time: Number(message.msgTime) || Math.floor(Date.now() / 1e3),
      self_id: numberId(this.#self.uin),
      post_type: postType,
      message_type: group ? "group" : "private",
      sub_type: group ? "normal" : message.chatType === ChatType.TEMP_C2C_FROM_GROUP ? "group" : "friend",
      message_id: shortId,
      message_seq: shortId,
      real_id: shortId,
      user_id: numberId(senderUin),
      raw_message: rawMessage,
      font: 14,
      message: this.#options.messageFormat === "string" ? rawMessage : segments,
      message_format: this.#options.messageFormat,
      sender: {
        user_id: numberId(senderUin),
        nickname: message.sendNickName ?? message.peerName ?? "",
        card: message.sendMemberName ?? ""
      },
      ...group ? { group_id: numberId(message.peerUin || message.peerUid), group_name: message.peerName ?? "" } : {}
    };
    this.#options.onEvent(event);
  }
  async #convertElements(message, peer) {
    const segments = [];
    for (const rawElement of message.elements ?? []) {
      const element = rawElement;
      let handled = true;
      if (element.textElement) {
        const atType = element.textElement.atType ?? AtType.UNKNOWN;
        if (atType === AtType.UNKNOWN) {
          const text2 = element.textElement.content ?? "";
          if (text2) segments.push({ type: "text", data: { text: text2 } });
        } else {
          let qq = "all";
          if (atType !== AtType.ALL) {
            const atUid = element.textElement.atNtUid ?? "";
            qq = numberId(element.textElement.atUid) ? String(numberId(element.textElement.atUid)) : await this.resolveUinByUid(atUid);
          }
          segments.push({ type: "at", data: { qq } });
        }
      } else if (element.faceElement) {
        segments.push({ type: "face", data: { id: String(element.faceElement.faceIndex ?? 0) } });
      } else if (element.marketFaceElement) {
        segments.push({
          type: "mface",
          data: {
            emoji_package_id: String(element.marketFaceElement.emojiPackageId ?? ""),
            emoji_id: String(element.marketFaceElement.emojiId ?? ""),
            key: String(element.marketFaceElement.key ?? ""),
            summary: element.marketFaceElement.faceName ?? "[\u5546\u57CE\u8868\u60C5]"
          }
        });
      } else if (element.picElement) {
        segments.push({
          type: "image",
          data: {
            file: element.picElement.fileName ?? "",
            url: element.picElement.originImageUrl ?? element.picElement.filePath ?? "",
            file_size: Number(element.picElement.fileSize ?? 0),
            summary: element.picElement.summary ?? ""
          }
        });
      } else if (element.fileElement) {
        segments.push({
          type: "file",
          data: {
            file: element.fileElement.fileName ?? "",
            file_size: Number(element.fileElement.fileSize ?? 0),
            ...element.fileElement.filePath ? { path: element.fileElement.filePath } : {},
            ...element.fileElement.fileUuid ? { file_id: element.fileElement.fileUuid } : {}
          }
        });
      } else if (element.pttElement) {
        segments.push({
          type: "record",
          data: {
            file: element.pttElement.fileName ?? "",
            ...element.pttElement.filePath ? { path: element.pttElement.filePath } : {}
          }
        });
      } else if (element.videoElement) {
        segments.push({
          type: "video",
          data: {
            file: element.videoElement.fileName ?? "",
            ...element.videoElement.filePath ? { path: element.videoElement.filePath } : {}
          }
        });
      } else if (element.replyElement) {
        const rawId = element.replyElement.replayMsgId ?? "";
        const reply = rawId ? this.#ids.byRaw(peer, rawId) : void 0;
        segments.push({ type: "reply", data: { id: reply?.shortId ?? 0, seq: reply?.shortId ?? 0 } });
      } else if (element.arkElement?.bytesData) {
        segments.push({ type: "json", data: { data: element.arkElement.bytesData } });
      } else if (element.multiForwardMsgElement) {
        segments.push({
          type: "forward",
          data: {
            id: message.msgId,
            res_id: String(element.multiForwardMsgElement.resId ?? ""),
            summary: element.multiForwardMsgElement.fileName ?? ""
          }
        });
      } else if (element.giphyElement) {
        segments.push({
          type: "gif",
          data: {
            id: String(element.giphyElement.id ?? ""),
            width: Number(element.giphyElement.width ?? 0),
            height: Number(element.giphyElement.height ?? 0)
          }
        });
      } else if (element.markdownElement) {
        segments.push({ type: "markdown", data: { content: String(element.markdownElement.content ?? "") } });
      } else if (element.grayTipElement || element.inlineKeyboardElement) {
        handled = false;
      } else {
        handled = false;
      }
      if (!handled) {
        segments.push({ type: "qq", data: { element: toJsonSafe(element) } });
      }
    }
    return segments.length ? segments : [{ type: "text", data: { text: "[\u6682\u4E0D\u652F\u6301\u7684\u6D88\u606F\u7C7B\u578B]" } }];
  }
  async #buildElements(peer, segments) {
    const elements = [];
    for (const segment of segments) {
      switch (segment.type) {
        case "text":
          elements.push({
            elementType: ElementType.TEXT,
            elementId: "",
            textElement: {
              content: String(segment.data.text ?? ""),
              atType: AtType.UNKNOWN,
              atUid: "",
              atTinyId: "",
              atNtUid: ""
            }
          });
          break;
        case "at": {
          if (peer.chatType !== ChatType.GROUP) break;
          const qq = String(segment.data.qq ?? "");
          if (!qq) break;
          if (qq === "all") {
            elements.push({
              elementType: ElementType.TEXT,
              elementId: "",
              textElement: {
                content: "@\u5168\u4F53\u6210\u5458",
                atType: AtType.ALL,
                atUid: "all",
                atTinyId: "all",
                atNtUid: "all"
              }
            });
            break;
          }
          const members = await this.#loadGroupMembers(peer.peerUid, false);
          const member = [...members.values()].find((item) => String(item.uin) === qq);
          if (!member) throw new Error(`\u7FA4\u6210\u5458 ${qq} \u4E0D\u5B58\u5728\u6216\u7F13\u5B58\u7F3A\u5931`);
          elements.push({
            elementType: ElementType.TEXT,
            elementId: "",
            textElement: {
              content: `@${member.cardName || member.nick || qq}`,
              atType: AtType.ONE,
              atUid: qq,
              atTinyId: "",
              atNtUid: member.uid
            }
          });
          break;
        }
        case "face": {
          const id = Number(segment.data.id ?? 0);
          if (!Number.isFinite(id) || id <= 0) throw new Error("\u65E0\u6548\u7684\u8868\u60C5 ID");
          const faceType = id >= 222 ? 2 : 1;
          elements.push({
            elementType: ElementType.FACE,
            elementId: "",
            faceElement: {
              faceIndex: id,
              faceType,
              faceText: "",
              sourceType: 1,
              stickerType: faceType === 2 ? 2 : 0,
              packId: "",
              stickerId: ""
            }
          });
          break;
        }
        case "reply": {
          const entry = this.#ids.get(Number(segment.data.id ?? 0));
          if (!entry) throw new Error("\u56DE\u590D\u7684\u6D88\u606F\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F");
          elements.push({
            elementType: ElementType.REPLY,
            elementId: "",
            replyElement: {
              replayMsgId: entry.raw.msgId,
              replayMsgSeq: entry.raw.msgSeq,
              senderUin: entry.raw.senderUin,
              senderUinStr: entry.raw.senderUin,
              replyMsgTime: entry.raw.msgTime,
              replyMsgClientSeq: entry.raw.clientSeq,
              _replyMsgPeer: entry.peer
            }
          });
          break;
        }
        case "json": {
          const data = segment.data.data;
          elements.push({
            elementType: ElementType.ARK,
            elementId: "",
            arkElement: { bytesData: typeof data === "string" ? data : JSON.stringify(data) }
          });
          break;
        }
        case "image": {
          const msgService = this.#msgService ?? this.#session.getMsgService?.();
          if (!msgService) throw new Error("QQ \u6D88\u606F\u670D\u52A1\u5C1A\u672A\u5C31\u7EEA");
          elements.push(await buildImageElement({
            msgService,
            tempDir: this.#options.tempDir,
            logger: this.#log
          }, segment.data));
          break;
        }
        case "file": {
          const msgService = this.#msgService ?? this.#session.getMsgService?.();
          if (!msgService) throw new Error("QQ \u6D88\u606F\u670D\u52A1\u5C1A\u672A\u5C31\u7EEA");
          elements.push(await buildFileElement({
            msgService,
            tempDir: this.#options.tempDir,
            logger: this.#log
          }, segment.data));
          break;
        }
        case "mface":
          elements.push(buildMarketFaceElement(segment.data));
          break;
        case "qq": {
          const raw = reviveJson(segment.data.element ?? segment.data);
          if (!raw || typeof raw !== "object" || typeof raw.elementType !== "number") {
            throw new Error("qq \u6D88\u606F\u6BB5\u9700\u8981 element \u539F\u59CB QQ \u5143\u7D20\u5BF9\u8C61");
          }
          elements.push(raw);
          break;
        }
        case "record":
        case "video":
        case "forward":
          throw new Error(`\u6807\u51C6 ${segment.type} \u53D1\u9001\u5C1A\u672A\u5B9E\u73B0\uFF1B\u53EF\u4F7F\u7528 qq \u6D88\u606F\u6BB5\u900F\u4F20\u539F\u59CB\u5143\u7D20\uFF0C\u6216\u901A\u8FC7 qq_call \u4E0A\u4F20\u540E\u53D1\u9001`);
        default:
          throw new Error(`\u4E0D\u652F\u6301\u7684 OneBot \u6D88\u606F\u6BB5: ${segment.type}`);
      }
    }
    return elements;
  }
  async #loadGroupMembers(groupCode, force) {
    const cached = this.#memberCache.get(groupCode);
    if (cached && !force) return cached;
    const service = this.#session.getGroupService?.();
    if (!service?.getAllMemberList) return cached ?? /* @__PURE__ */ new Map();
    const result = await service.getAllMemberList(groupCode, force);
    const infos = result?.result?.infos;
    if (infos instanceof Map) {
      if (this.#memberCache.size >= MAX_MEMBER_CACHE) {
        const first = this.#memberCache.keys().next().value;
        if (first) this.#memberCache.delete(first);
      }
      this.#memberCache.set(groupCode, infos);
      return infos;
    }
    return cached ?? /* @__PURE__ */ new Map();
  }
  #groupMemberPayload(member, groupId) {
    return {
      group_id: numberId(groupId),
      user_id: numberId(member.uin),
      nickname: member.nick ?? "",
      card: member.cardName ?? "",
      role: roleName(member.role),
      join_time: Number(member.joinTime ?? 0),
      last_sent_time: Number(member.lastSpeakTime ?? 0),
      shut_up_timestamp: Number(member.shutUpTime ?? 0),
      is_robot: Boolean(member.isRobot),
      sex: member.sex === 1 ? "male" : member.sex === 2 ? "female" : "unknown",
      age: Number(member.age ?? 0)
    };
  }
  async #waitGroupList(service, force) {
    const addListener = service.addKernelGroupListener?.bind(service);
    const getGroupList = service.getGroupList?.bind(service);
    if (!addListener || !getGroupList) return [];
    return new Promise((resolve) => {
      let listenerId = null;
      let settled = false;
      let timer = null;
      const finish = (groups) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (listenerId !== null) {
          try {
            service.removeKernelGroupListener?.(listenerId);
          } catch {
          }
        }
        resolve(groups);
      };
      const listener = {
        onGroupListUpdate: (_type, groups) => {
          if (Array.isArray(groups)) finish(groups);
        }
      };
      try {
        listenerId = addListener(listener);
      } catch {
        resolve([]);
        return;
      }
      timer = setTimeout(() => finish([]), 4e3);
      timer.unref?.();
      Promise.resolve(getGroupList(force)).then((result) => {
        const record = result;
        const groups = record.groupList ?? record.groups ?? record.data;
        if (Array.isArray(groups)) finish(groups);
      }).catch(() => finish([]));
    });
  }
  async #handleRecall(chatType, peerUid, msgSeq) {
    const peer = { chatType, peerUid, guildId: "" };
    const entry = this.#ids.bySeq(peer, msgSeq);
    if (!entry) return;
    const raw = entry.raw;
    const group = chatType === ChatType.GROUP;
    const userId = numberId(raw.senderUin);
    const event = {
      time: Math.floor(Date.now() / 1e3),
      self_id: numberId(this.#self.uin),
      post_type: "notice",
      notice_type: group ? "group_recall" : "friend_recall",
      message_id: entry.shortId,
      user_id: userId,
      operator_id: numberId(this.#self.uin),
      ...group ? { group_id: numberId(raw.peerUin || peerUid) } : {}
    };
    this.#options.onEvent(event);
  }
};

// examples/plugins/onebotv11/src/qq/capture.ts
function looksLikeSession(value) {
  if (!value || typeof value !== "object" && typeof value !== "function") return false;
  const candidate = value;
  return typeof candidate.getMsgService === "function" || typeof candidate.getGroupService === "function" || typeof candidate.getUixConvertService === "function";
}
var QQSessionCapture = class {
  #logger;
  #callbacks;
  #originalDlopen = null;
  #installed = false;
  #captured = false;
  #wrapper = null;
  #wrapperPath = null;
  #loginService = null;
  #loginListenerId = null;
  #session = null;
  #self = null;
  #phase = "waiting-wrapper";
  #message = "\u7B49\u5F85 QQ wrapper.node \u52A0\u8F7D";
  #started = false;
  #acquireTimer = null;
  #acquireAttempts = 0;
  #disposed = false;
  constructor(logger, callbacks) {
    this.#logger = logger;
    this.#callbacks = callbacks;
  }
  get status() {
    return {
      phase: this.#phase,
      message: this.#message,
      self: this.#self,
      wrapperPath: this.#wrapperPath,
      sessionCaptured: Boolean(this.#session),
      updatedAt: Date.now()
    };
  }
  start() {
    if (this.#installed) return;
    this.#installed = true;
    const original = process.dlopen;
    this.#originalDlopen = original;
    const capture = this;
    process.dlopen = function patchedDlopen(...args) {
      const result = Reflect.apply(original, this, args);
      const module2 = args[0];
      const filename = String(args[1] ?? "");
      if (!capture.#captured && module2 && /wrapper\.node$/i.test(filename)) {
        capture.#captured = true;
        capture.#wrapperPath = filename;
        process.dlopen = original;
        capture.#logger.info(`[onebot] captured QQ wrapper: ${filename}`);
        try {
          capture.#installWrapper(module2.exports);
        } catch (error) {
          capture.#logger.error("[onebot] wrapper inspection failed", error);
          capture.#update("error", `\u521D\u59CB\u5316 wrapper \u5931\u8D25: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return result;
    };
    this.#update("waiting-wrapper", this.#message);
  }
  stop() {
    this.#disposed = true;
    if (this.#acquireTimer) clearTimeout(this.#acquireTimer);
    this.#acquireTimer = null;
    if (this.#loginService && this.#loginListenerId !== null) {
      try {
        this.#loginService.removeKernelLoginListener?.(this.#loginListenerId);
      } catch {
      }
    }
    if (this.#originalDlopen && process.dlopen !== this.#originalDlopen) {
      process.dlopen = this.#originalDlopen;
    }
    this.#update("stopped", "\u5DF2\u505C\u6B62");
  }
  #installWrapper(wrapper) {
    this.#wrapper = wrapper;
    const raw = wrapper;
    this.#logger.info(`[onebot] wrapper exports: ${Object.getOwnPropertyNames(raw).slice(0, 40).join(", ")}`);
    this.#describeService("NodeIQQNTWrapperSession", raw.NodeIQQNTWrapperSession);
    this.#describeService("NodeIQQNTStartupSessionWrapper", raw.NodeIQQNTStartupSessionWrapper);
    const loginService = wrapper.NodeIKernelLoginService?.get?.();
    if (loginService) {
      this.#loginService = loginService;
      this.#attachLoginListener(loginService);
    } else {
      this.#logger.warn("[onebot] NodeIKernelLoginService.get() unavailable");
    }
    this.#update("waiting-login", "wrapper \u5DF2\u52A0\u8F7D\uFF0C\u7B49\u5F85\u804A\u5929\u754C\u9762\u767B\u5F55 QQ");
  }
  #describeService(name, service) {
    if (!service) {
      this.#logger.warn(`[onebot] wrapper \u672A\u5BFC\u51FA ${name}`);
      return;
    }
    try {
      this.#logger.info(`[onebot] ${name} members: ${Object.getOwnPropertyNames(service).slice(0, 40).join(", ")}`);
    } catch {
    }
  }
  #attachLoginListener(service) {
    const capture = this;
    const listener = {
      onQRCodeLoginSucceed(result) {
        const uin = String(result?.uin ?? "");
        const uid = String(result?.uid ?? "");
        capture.#logger.info(`[onebot] QQ login succeeded: ${uin || "unknown"}`);
        if (uin) capture.#setSelf({ uin, uid, nick: String(result.nickName ?? "") });
        capture.#scheduleAcquire(800);
      },
      onUserLoggedIn(userid) {
        capture.#logger.info(`[onebot] QQ already logged in: ${userid || "unknown"}`);
        if (userid) {
          capture.#setSelf({
            uin: String(userid),
            uid: capture.#self?.uid ?? "",
            nick: capture.#self?.nick ?? ""
          });
        }
        capture.#scheduleAcquire(800);
      },
      onLoginConnected() {
        capture.#logger.debug("[onebot] login service connected");
      },
      onLoginDisConnected() {
        capture.#backOffline("QQ \u767B\u5F55\u670D\u52A1\u5DF2\u65AD\u5F00");
      },
      onLogoutSucceed() {
        capture.#backOffline("QQ \u5DF2\u9000\u51FA\u767B\u5F55");
      },
      onQRCodeSessionFailed(errType, errCode) {
        capture.#logger.warn(`[onebot] QQ \u767B\u5F55\u5931\u8D25 (${errType}/${errCode})`);
      },
      onLoginFailed(...args) {
        capture.#logger.warn("[onebot] QQ \u767B\u5F55\u5931\u8D25", args);
      }
    };
    try {
      if (service.addKernelLoginListener) {
        this.#loginListenerId = service.addKernelLoginListener(listener);
      }
    } catch (error) {
      this.#logger.warn("[onebot] unable to attach login listener", error);
    }
  }
  #setSelf(self) {
    this.#self = {
      uin: self.uin,
      uid: self.uid || this.#self?.uid || "",
      nick: self.nick || this.#self?.nick || ""
    };
    this.#update("starting", "\u5DF2\u767B\u5F55\uFF0C\u6B63\u5728\u8FDE\u63A5 QQ \u4F1A\u8BDD");
    this.#scheduleAcquire(800);
  }
  #scheduleAcquire(delay = 1e3) {
    if (this.#disposed || this.#started) return;
    if (this.#acquireTimer) clearTimeout(this.#acquireTimer);
    this.#acquireTimer = setTimeout(() => {
      this.#acquireTimer = null;
      void this.#acquireSession();
    }, delay);
    this.#acquireTimer.unref?.();
  }
  async #acquireSession() {
    if (this.#disposed || this.#started) return;
    if (!this.#wrapper || !this.#self?.uin) return;
    const raw = this.#wrapper;
    const service = raw.NodeIQQNTWrapperSession;
    let session;
    try {
      const getter = service?.getNTWrapperSession;
      if (typeof getter === "function") {
        const candidate = getter.call(service, "nt_1");
        const resolved = candidate && typeof candidate.then === "function" ? await candidate : candidate;
        if (looksLikeSession(resolved)) session = resolved;
      }
    } catch (error) {
      this.#logger.warn("[onebot] unable to acquire QQ wrapper session", error);
    }
    if (session) {
      this.#session = session;
      this.#logger.info("[onebot] acquired QQ wrapper session");
      this.#start();
      return;
    }
    this.#acquireAttempts += 1;
    if (this.#acquireAttempts % 5 === 0) {
      this.#logger.warn(
        `[onebot] waiting for QQ wrapper session (attempt ${this.#acquireAttempts}); if this persists, QQ's current wrapper may use another session API`
      );
    }
    if (this.#acquireAttempts < 60) this.#scheduleAcquire(1e3);
    else this.#update("error", "\u65E0\u6CD5\u83B7\u53D6 QQ wrapper \u4F1A\u8BDD");
  }
  #start() {
    if (this.#disposed || this.#started || !this.#session || !this.#self?.uin) return;
    this.#started = true;
    this.#update("starting", "\u6B63\u5728\u8FDE\u63A5 QQ \u6D88\u606F\u670D\u52A1");
    void Promise.resolve(this.#callbacks.onSession(this.#session, this.#self)).then(() => this.#update("ready", "OneBot \u5DF2\u5C31\u7EEA")).catch((error) => {
      this.#started = false;
      this.#logger.error("[onebot] session callback failed", error);
      this.#update("error", error instanceof Error ? error.message : String(error));
      this.#scheduleAcquire(3e3);
    });
  }
  #backOffline(reason) {
    this.#logger.warn(`[onebot] QQ offline: ${reason}`);
    this.#update("offline", reason);
    try {
      this.#callbacks.onOffline(reason);
    } catch (error) {
      this.#logger.warn("[onebot] offline callback failed", error);
    }
    this.#started = false;
    this.#session = null;
    this.#self = null;
    this.#acquireAttempts = 0;
  }
  #update(phase, message) {
    this.#phase = phase;
    this.#message = message;
    try {
      this.#callbacks.onStatus(this.status);
    } catch (error) {
      this.#logger.warn("[onebot] status callback failed", error);
    }
  }
};

// examples/plugins/onebotv11/src/onebot/core.ts
var OneBotCore = class {
  #logger;
  #version;
  #startedAt = Date.now();
  #self = null;
  #actions = /* @__PURE__ */ new Map();
  #transports = [];
  #lastEventAt = null;
  #lastEventType = null;
  #heartbeat = null;
  #heartbeatInterval = 3e4;
  constructor(options) {
    this.#logger = options.logger;
    this.#version = options.version;
  }
  get self() {
    return this.#self;
  }
  get online() {
    return Boolean(this.#self);
  }
  get version() {
    return this.#version;
  }
  registerAction(name, handler) {
    this.#actions.set(name, handler);
  }
  setHeartbeatInterval(ms) {
    this.#heartbeatInterval = Math.max(1e3, Math.floor(ms));
    if (this.#self) {
      this.#restartHeartbeat();
    }
  }
  setSelf(self) {
    const wasOnline = Boolean(this.#self);
    this.#self = self;
    if (self && !wasOnline) {
      this.#restartHeartbeat();
      void this.emitEvent(this.lifecycleEvent("enable"));
    } else if (!self && wasOnline) {
      this.#stopHeartbeat();
      void this.emitEvent(this.lifecycleEvent("disable"));
    }
  }
  async replaceTransports(transports) {
    const old = this.#transports;
    this.#transports = [];
    for (const transport of old) {
      try {
        await transport.close();
      } catch (error) {
        this.#logger.warn(`[onebot] close transport ${transport.name} failed`, error);
      }
    }
    this.#transports = transports;
    for (const transport of transports) {
      try {
        await transport.open();
      } catch (error) {
        this.#logger.error(`[onebot] open transport ${transport.name} failed`, error);
      }
    }
    if (this.#self) {
      await this.emitEvent(this.lifecycleEvent("enable"));
    }
  }
  async close() {
    this.#stopHeartbeat();
    this.setSelf(null);
    const transports = this.#transports;
    this.#transports = [];
    for (const transport of transports) {
      try {
        await transport.close();
      } catch (error) {
        this.#logger.warn(`[onebot] close transport ${transport.name} failed`, error);
      }
    }
  }
  lifecycleEvent(subType) {
    return {
      time: Math.floor(Date.now() / 1e3),
      self_id: this.#self?.user_id ?? 0,
      post_type: "meta_event",
      meta_event_type: "lifecycle",
      sub_type: subType
    };
  }
  heartbeatEvent() {
    return {
      time: Math.floor(Date.now() / 1e3),
      self_id: this.#self?.user_id ?? 0,
      post_type: "meta_event",
      meta_event_type: "heartbeat",
      status: {
        online: Boolean(this.#self),
        good: Boolean(this.#self)
      },
      interval: this.#heartbeatInterval
    };
  }
  async emitEvent(event) {
    this.#lastEventAt = Date.now();
    this.#lastEventType = `${event.post_type}/${String(event.message_type ?? event.notice_type ?? event.meta_event_type ?? "")}`;
    const transports = [...this.#transports];
    await Promise.allSettled(transports.map((transport) => transport.sendEvent(event)));
  }
  async dispatchAction(action, params, echo, transport) {
    const handler = this.#actions.get(action);
    if (!handler) {
      return this.#failed(1404, `\u4E0D\u652F\u6301\u7684 API: ${action}`, echo);
    }
    try {
      const data = await handler(params, { transport, echo });
      return { status: "ok", retcode: 0, data: data ?? null, message: "", wording: "", echo };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#logger.warn(`[onebot] action ${action} failed: ${message}`);
      return this.#failed(200, message, echo);
    }
  }
  getStatus() {
    return {
      startedAt: this.#startedAt,
      uptime: Math.floor((Date.now() - this.#startedAt) / 1e3),
      online: Boolean(this.#self),
      self: this.#self,
      actions: this.#actions.size,
      transports: this.#transports.map((transport) => transport.status()),
      lastEventAt: this.#lastEventAt,
      lastEventType: this.#lastEventType
    };
  }
  #failed(retcode, message, echo) {
    return { status: "failed", retcode, data: null, message, wording: message, echo };
  }
  #restartHeartbeat() {
    this.#stopHeartbeat();
    if (this.#heartbeatInterval <= 0) return;
    this.#heartbeat = setInterval(() => {
      void this.emitEvent(this.heartbeatEvent());
    }, this.#heartbeatInterval);
    this.#heartbeat.unref?.();
  }
  #stopHeartbeat() {
    if (this.#heartbeat) clearInterval(this.#heartbeat);
    this.#heartbeat = null;
  }
};

// examples/plugins/onebotv11/src/onebot/actions.ts
function requireAdapter(context) {
  const adapter = context.getAdapter();
  if (!adapter) throw new Error("QQ \u4F1A\u8BDD\u5C1A\u672A\u5C31\u7EEA");
  return adapter;
}
function int(value, label) {
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Error(`${label} \u65E0\u6548`);
  return result;
}
function text(value, label) {
  if (typeof value !== "string" || !value) throw new Error(`${label} \u4E0D\u80FD\u4E3A\u7A7A`);
  return value;
}
function idText(value, label) {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  throw new Error(`${label} \u4E0D\u80FD\u4E3A\u7A7A`);
}
function booleanValue(value, fallback = false) {
  if (typeof value === "string") return value === "true" || value === "1";
  if (typeof value === "boolean") return value;
  return fallback;
}
function messageSegments(params) {
  return normalizeMessage(params.message, booleanValue(params.auto_escape));
}
function registerActions(core, context, logger) {
  core.registerAction("get_login_info", () => {
    const self = context.getSelf();
    if (!self) throw new Error("QQ \u5C1A\u672A\u767B\u5F55");
    return { user_id: self.user_id, nickname: self.nickname };
  });
  core.registerAction("get_version_info", () => ({
    app_name: "PacmanNTQQ",
    app_version: context.version,
    protocol_version: "v11",
    extra: { onebot: "pacmanntqq-onebotv11" }
  }));
  core.registerAction("get_status", () => {
    const coreStatus = core.getStatus();
    return {
      online: coreStatus.online,
      good: coreStatus.online,
      app_initialized: true,
      app_enabled: true,
      plugins_good: true,
      stat: {
        uptime: coreStatus.uptime,
        actions: coreStatus.actions,
        transports: coreStatus.transports
      }
    };
  });
  core.registerAction("can_send_image", () => ({ yes: context.getAdapter() !== null }));
  core.registerAction("can_send_record", () => ({ yes: false }));
  const resolvePeer = async (params, forcedChatType) => {
    const adapter = requireAdapter(context);
    const chatType = forcedChatType ?? (params.message_type === "group" || params.group_id !== void 0 && params.user_id === void 0 ? 2 : 1);
    const peerUid = chatType === 2 ? idText(params.group_id, "group_id") : await adapter.resolveUidByUin(idText(params.user_id, "user_id"));
    return { chatType, peerUid, guildId: "" };
  };
  const send = async (params, chatType) => {
    const adapter = requireAdapter(context);
    return adapter.sendMessage(await resolvePeer(params, chatType), messageSegments(params));
  };
  core.registerAction("send_private_msg", (params) => send(params, 1));
  core.registerAction("send_group_msg", (params) => send(params, 2));
  core.registerAction("send_msg", async (params) => {
    if (params.message_type === "group" || params.group_id !== void 0 && params.user_id === void 0) {
      return send(params, 2);
    }
    if (params.message_type === "private" || params.user_id !== void 0) {
      return send(params, 1);
    }
    throw new Error("send_msg \u9700\u8981 user_id \u6216 group_id");
  });
  core.registerAction("get_msg", async (params) => {
    const adapter = requireAdapter(context);
    const message = await adapter.getMessage(int(params.message_id, "message_id"));
    if (!message) throw new Error("\u6D88\u606F\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F");
    return message;
  });
  core.registerAction("delete_msg", async (params) => {
    const adapter = requireAdapter(context);
    await adapter.recall(int(params.message_id, "message_id"));
    return null;
  });
  core.registerAction("get_friend_list", async () => {
    return requireAdapter(context).getFriendList();
  });
  core.registerAction("get_group_list", async (params) => {
    return requireAdapter(context).getGroupList(booleanValue(params.no_cache));
  });
  core.registerAction("get_group_member_list", async (params) => {
    return requireAdapter(context).getGroupMemberList(
      idText(params.group_id, "group_id"),
      booleanValue(params.no_cache)
    );
  });
  core.registerAction("get_group_member_info", async (params) => {
    return requireAdapter(context).getGroupMemberInfo(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id")
    );
  });
  core.registerAction("get_stranger_info", async (params) => {
    return requireAdapter(context).getStrangerInfo(int(params.user_id, "user_id"));
  });
  core.registerAction("set_group_ban", async (params) => {
    await requireAdapter(context).setGroupBan(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      int(params.duration ?? 1800, "duration")
    );
    return null;
  });
  core.registerAction("set_group_whole_ban", async (params) => {
    await requireAdapter(context).setGroupWholeBan(
      idText(params.group_id, "group_id"),
      booleanValue(params.enable, true)
    );
    return null;
  });
  core.registerAction("set_group_kick", async (params) => {
    await requireAdapter(context).kickGroupMember(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      booleanValue(params.reject_add_request)
    );
    return null;
  });
  core.registerAction("set_group_card", async (params) => {
    await requireAdapter(context).setGroupCard(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      String(params.card ?? "")
    );
    return null;
  });
  core.registerAction("set_group_name", async (params) => {
    await requireAdapter(context).setGroupName(
      idText(params.group_id, "group_id"),
      text(params.group_name, "group_name")
    );
    return null;
  });
  core.registerAction("get_group_info", async (params) => {
    return requireAdapter(context).getGroupInfo(idText(params.group_id, "group_id"));
  });
  core.registerAction("set_group_admin", async (params) => {
    await requireAdapter(context).setGroupAdmin(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      booleanValue(params.enable, true)
    );
    return null;
  });
  core.registerAction("set_group_leave", async (params) => {
    await requireAdapter(context).leaveGroup(
      idText(params.group_id, "group_id"),
      booleanValue(params.is_dismiss, false)
    );
    return null;
  });
  core.registerAction("set_friend_add_request", async (params) => {
    await requireAdapter(context).requestFriend(
      idText(params.flag, "flag"),
      booleanValue(params.approve, true),
      typeof params.remark === "string" ? params.remark : void 0
    );
    return null;
  });
  core.registerAction("set_group_add_request", async (params) => {
    await requireAdapter(context).requestGroup(
      idText(params.flag, "flag"),
      booleanValue(params.approve, true),
      typeof params.reason === "string" ? params.reason : " "
    );
    return null;
  });
  core.registerAction("qq_send_raw_msg", async (params) => {
    const adapter = requireAdapter(context);
    const elements = Array.isArray(params.elements) ? params.elements : [];
    return adapter.sendRawMessage(await resolvePeer(params), elements);
  });
  core.registerAction("qq_call", async (params) => {
    const adapter = requireAdapter(context);
    const args = Array.isArray(params.args) ? params.args : [];
    return adapter.callQQService(
      text(params.service, "service"),
      text(params.method, "method"),
      args
    );
  });
  core.registerAction("qq_services", () => {
    return requireAdapter(context).listQQServices();
  });
  logger.info(`[onebot] registered ${core.getStatus().actions} actions`);
}

// examples/plugins/onebotv11/src/onebot/http-server.ts
var import_node_http = __toESM(require("node:http"), 1);

// examples/plugins/onebotv11/src/onebot/transport-util.ts
var MAX_BODY = 16 * 1024 * 1024;
function endpointTokenFromRequest(req, url) {
  const authorization = req.headers.authorization;
  if (typeof authorization === "string") {
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
    if (bearer?.[1]) return bearer[1];
    if (authorization.trim()) return authorization.trim();
  }
  return url.searchParams.get("access_token") ?? "";
}
function authorizeRequest(req, url, token) {
  return !token || endpointTokenFromRequest(req, url) === token;
}
async function readBody(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY) throw new Error("\u8BF7\u6C42\u4F53\u8FC7\u5927");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}
function parseRequestBody(text2, contentType) {
  if (!text2.trim()) return {};
  if (contentType?.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text2));
  }
  return JSON.parse(text2);
}
function writeCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}
async function handleHttpAction(core, request, transport) {
  const requests = Array.isArray(request) ? request : [request];
  const results = [];
  for (const item of requests) {
    if (!item || typeof item !== "object") {
      results.push({ status: "failed", retcode: 1400, data: null, message: "\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF" });
      continue;
    }
    const record = item;
    const action = typeof record.action === "string" ? record.action : "";
    const params = record.params && typeof record.params === "object" && !Array.isArray(record.params) ? record.params : {};
    const echo = record.echo;
    results.push(await core.dispatchAction(action, params, echo, transport));
  }
  return Array.isArray(request) ? results : results[0];
}
function jsonSend(res, statusCode, value) {
  const body = JSON.stringify(value);
  writeCors(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(body));
  res.end(body);
}
function logSafe(logger, label, error) {
  logger.warn(label, error instanceof Error ? error.message : String(error));
}

// examples/plugins/onebotv11/src/onebot/http-server.ts
var HttpApiTransport = class {
  constructor(config, token, core, logger, version) {
    this.config = config;
    this.token = token;
    this.core = core;
    this.logger = logger;
    this.version = version;
  }
  config;
  token;
  core;
  logger;
  version;
  name = "http-server";
  kind = "http";
  #server = null;
  #active = false;
  #lastError = null;
  async open() {
    if (this.#active) return;
    const server = import_node_http.default.createServer((req, res) => {
      void this.#handle(req, res).catch((error) => {
        this.#lastError = error instanceof Error ? error.message : String(error);
        logSafe(this.logger, "[onebot][http] request failed", error);
        try {
          if (!res.headersSent) jsonSend(res, 500, { status: "failed", retcode: 500, data: null, message: this.#lastError });
        } catch {
        }
      });
    });
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off("listening", onListening);
        this.#lastError = error.message;
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(this.config.port, this.config.host);
    });
    this.#server = server;
    this.#active = true;
    this.#lastError = null;
    this.logger.info(`[onebot][http] listening on http://${this.config.host}:${this.config.port}`);
  }
  async close() {
    const server = this.#server;
    this.#server = null;
    this.#active = false;
    if (!server) return;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }
  async sendEvent(_event) {
  }
  status() {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.config.enabled,
      active: this.#active,
      detail: this.#active ? `${this.config.host}:${this.config.port}` : this.#lastError ?? "\u672A\u542F\u52A8",
      lastError: this.#lastError
    };
  }
  async #handle(req, res) {
    writeCors(res);
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
    if (!authorizeRequest(req, url, this.token)) {
      jsonSend(res, 403, { status: "failed", retcode: 1403, data: null, message: "access token \u9A8C\u8BC1\u5931\u8D25" });
      return;
    }
    if (req.method === "GET" && !url.searchParams.has("action")) {
      jsonSend(res, 200, {
        name: "PacmanNTQQ OneBot v11",
        version: this.version,
        protocol: "OneBot v11",
        status: this.core.getStatus()
      });
      return;
    }
    let request;
    if (req.method === "GET") {
      const params = {};
      for (const [key, value] of url.searchParams) {
        if (key !== "action" && key !== "echo" && key !== "access_token") params[key] = value;
      }
      request = {
        action: url.searchParams.get("action"),
        params,
        echo: url.searchParams.get("echo") ?? void 0
      };
    } else if (req.method === "POST") {
      const text2 = await readBody(req);
      const parsed = parseRequestBody(text2, req.headers["content-type"]);
      const pathAction = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed;
        if (!record.action && pathAction) record.action = pathAction;
      } else if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object" && !item.action && pathAction) {
            item.action = pathAction;
          }
        }
      }
      request = parsed;
    } else {
      jsonSend(res, 405, { status: "failed", retcode: 1405, data: null, message: "Method not allowed" });
      return;
    }
    const response = await handleHttpAction(this.core, request, this.name);
    jsonSend(res, 200, response);
  }
};

// examples/plugins/onebotv11/src/onebot/ws-server.ts
var import_node_http2 = __toESM(require("node:http"), 1);

// node_modules/ws/wrapper.mjs
var import_stream = __toESM(require_stream(), 1);
var import_extension = __toESM(require_extension(), 1);
var import_permessage_deflate = __toESM(require_permessage_deflate(), 1);
var import_receiver = __toESM(require_receiver(), 1);
var import_sender = __toESM(require_sender(), 1);
var import_subprotocol = __toESM(require_subprotocol(), 1);
var import_websocket = __toESM(require_websocket(), 1);
var import_websocket_server = __toESM(require_websocket_server(), 1);

// examples/plugins/onebotv11/src/onebot/ws-server.ts
var WsServerTransport = class {
  constructor(config, token, core, logger) {
    this.config = config;
    this.token = token;
    this.core = core;
    this.logger = logger;
  }
  config;
  token;
  core;
  logger;
  name = "ws-server";
  kind = "ws";
  #server = null;
  #wss = null;
  #clients = /* @__PURE__ */ new Map();
  #active = false;
  #lastError = null;
  async open() {
    if (this.#active) return;
    const server = import_node_http2.default.createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      if (!authorizeRequest(req, url, this.token)) {
        jsonSend(res, 403, { status: "failed", retcode: 1403, data: null, message: "access token \u9A8C\u8BC1\u5931\u8D25" });
        return;
      }
      jsonSend(res, 200, {
        name: "PacmanNTQQ OneBot v11 WebSocket",
        status: this.core.getStatus()
      });
    });
    const wss = new import_websocket_server.default({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      if (!authorizeRequest(req, url, this.token)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const path3 = url.pathname.replace(/\/+$/, "") || "/";
        const eventClient = path3 !== "/api";
        this.#clients.set(ws, { eventClient, remote: req.socket.remoteAddress ?? "" });
        ws.on("message", (data) => void this.#onMessage(ws, data).catch((error) => {
          logSafe(this.logger, "[onebot][ws] message failed", error);
          try {
            ws.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: String(error) }));
          } catch {
          }
        }));
        ws.on("close", () => this.#clients.delete(ws));
        ws.on("error", (error) => this.#lastError = error.message);
        if (this.core.online && eventClient) {
          try {
            ws.send(JSON.stringify(this.core.lifecycleEvent("connect")));
            ws.send(JSON.stringify(this.core.heartbeatEvent()));
          } catch {
          }
        }
      });
    });
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off("listening", onListening);
        this.#lastError = error.message;
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(this.config.port, this.config.host);
    });
    this.#server = server;
    this.#wss = wss;
    this.#active = true;
    this.#lastError = null;
    this.logger.info(`[onebot][ws] listening on ws://${this.config.host}:${this.config.port}`);
  }
  async close() {
    this.#active = false;
    for (const ws of this.#clients.keys()) {
      try {
        ws.close(1001, "server shutdown");
      } catch {
      }
    }
    this.#clients.clear();
    const wss = this.#wss;
    this.#wss = null;
    if (wss) await new Promise((resolve) => wss.close(() => resolve()));
    const server = this.#server;
    this.#server = null;
    if (server) {
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  }
  async sendEvent(event) {
    const body = JSON.stringify(event);
    for (const [ws, meta] of this.#clients) {
      if (!meta.eventClient || ws.readyState !== import_websocket.default.OPEN) continue;
      try {
        ws.send(body);
      } catch {
      }
    }
  }
  status() {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.config.enabled,
      active: this.#active,
      detail: this.#active ? `${this.config.host}:${this.config.port}` : this.#lastError ?? "\u672A\u542F\u52A8",
      clients: [...this.#clients.values()].filter((client) => client.eventClient).length,
      lastError: this.#lastError
    };
  }
  async #onMessage(ws, data) {
    let request;
    try {
      request = JSON.parse(data.toString());
    } catch {
      ws.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: "JSON \u89E3\u6790\u5931\u8D25" }));
      return;
    }
    const response = await handleHttpAction(this.core, request, this.name);
    if (ws.readyState === import_websocket.default.OPEN) ws.send(JSON.stringify(response));
  }
};

// examples/plugins/onebotv11/src/onebot/reverse-ws.ts
var ReverseWsTransport = class {
  constructor(config, token, core, logger) {
    this.config = config;
    this.token = token;
    this.core = core;
    this.logger = logger;
  }
  config;
  token;
  core;
  logger;
  name = "reverse-ws";
  kind = "reverse-ws";
  #socket = null;
  #timer = null;
  #enabled = false;
  #active = false;
  #lastError = null;
  async open() {
    this.#enabled = true;
    this.#connect();
  }
  async close() {
    this.#enabled = false;
    this.#active = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const socket = this.#socket;
    this.#socket = null;
    if (socket) {
      try {
        socket.close(1001, "server shutdown");
      } catch {
      }
    }
  }
  async sendEvent(event) {
    const socket = this.#socket;
    if (!socket || socket.readyState !== import_websocket.default.OPEN) return;
    socket.send(JSON.stringify(event));
  }
  status() {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.#enabled,
      active: this.#active,
      detail: this.#active ? this.config.url : this.#lastError ?? "\u7B49\u5F85\u8FDE\u63A5",
      lastError: this.#lastError
    };
  }
  #connect() {
    if (!this.#enabled || this.#socket) return;
    const headers = {
      "User-Agent": "PacmanNTQQ-OneBot/1.0",
      "X-Client-Role": "Universal"
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.core.self) headers["X-Self-ID"] = String(this.core.self.user_id);
    const socket = new import_websocket.default(this.config.url, {
      headers,
      handshakeTimeout: 1e4,
      perMessageDeflate: false,
      maxPayload: 16 * 1024 * 1024
    });
    this.#socket = socket;
    socket.on("open", () => {
      this.#active = true;
      this.#lastError = null;
      this.logger.info(`[onebot][reverse-ws] connected to ${this.config.url}`);
      if (this.core.online) {
        void this.sendEvent(this.core.lifecycleEvent("connect"));
        void this.sendEvent(this.core.heartbeatEvent());
      }
    });
    socket.on("message", (data) => {
      void (async () => {
        let request;
        try {
          request = JSON.parse(data.toString());
        } catch {
          socket.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: "JSON \u89E3\u6790\u5931\u8D25" }));
          return;
        }
        const response = await handleHttpAction(this.core, request, this.name);
        if (socket.readyState === import_websocket.default.OPEN) socket.send(JSON.stringify(response));
      })().catch((error) => logSafe(this.logger, "[onebot][reverse-ws] message failed", error));
    });
    socket.on("error", (error) => {
      this.#lastError = error.message;
      logSafe(this.logger, "[onebot][reverse-ws] connection error", error);
    });
    socket.on("close", () => {
      const wasActive = this.#active;
      this.#active = false;
      if (this.#socket === socket) this.#socket = null;
      if (wasActive) this.logger.warn("[onebot][reverse-ws] connection closed");
      this.#scheduleReconnect();
    });
  }
  #scheduleReconnect() {
    if (!this.#enabled || this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#connect();
    }, Math.max(1e3, this.config.reconnectInterval));
    this.#timer.unref?.();
  }
};

// examples/plugins/onebotv11/src/onebot/reverse-http.ts
var import_node_crypto2 = require("node:crypto");
var ReverseHttpTransport = class {
  constructor(config, token, core, logger) {
    this.config = config;
    this.token = token;
    this.core = core;
    this.logger = logger;
  }
  config;
  token;
  core;
  logger;
  name = "reverse-http";
  kind = "reverse-http";
  #enabled = false;
  #lastError = null;
  #lastSentAt = null;
  async open() {
    this.#enabled = true;
    this.#lastError = null;
  }
  async close() {
    this.#enabled = false;
  }
  async sendEvent(event) {
    if (!this.#enabled) return;
    const body = JSON.stringify(event);
    const headers = {
      "Content-Type": "application/json",
      "User-Agent": "PacmanNTQQ-OneBot/1.0"
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.core.self) headers["X-Self-ID"] = String(this.core.self.user_id);
    if (this.config.secret) {
      headers["X-Signature"] = `sha1=${(0, import_node_crypto2.createHmac)("sha1", this.config.secret).update(body).digest("hex")}`;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1e4);
    timeout.unref?.();
    try {
      const response = await fetch(this.config.url, {
        method: "POST",
        headers,
        body,
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      this.#lastSentAt = Date.now();
      this.#lastError = null;
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.logger.warn("[onebot][reverse-http] POST failed:", this.#lastError);
    } finally {
      clearTimeout(timeout);
    }
  }
  status() {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.#enabled,
      active: this.#enabled,
      detail: this.#lastError ? `${this.config.url} (${this.#lastError})` : this.#lastSentAt ? `${this.config.url} (last ${new Date(this.#lastSentAt).toLocaleTimeString()})` : this.config.url,
      lastError: this.#lastError
    };
  }
};

// examples/plugins/onebotv11/src/main.ts
function readHostInfo(ctx) {
  try {
    return JSON.parse(import_node_fs3.default.readFileSync(import_node_path2.default.join(ctx.paths.app, "pacntqq", "host.json"), "utf8"));
  } catch {
    return {};
  }
}
var OneBotPlugin = class {
  #ctx;
  #config;
  #core;
  #capture;
  #adapter = null;
  #captureStatus;
  #lastError = null;
  #applyQueue = Promise.resolve();
  #closed = false;
  constructor(ctx) {
    this.#ctx = ctx;
    const raw = ctx.config.get();
    this.#config = normalizeConfig(raw);
    if (!raw || Object.keys(raw).length === 0) ctx.config.set(this.#config);
    this.#core = new OneBotCore({ logger: ctx.log, version: String(ctx.manifest.version ?? "1.0.0") });
    this.#core.setHeartbeatInterval(this.#config.heartbeatInterval);
    registerActions(this.#core, {
      getAdapter: () => this.#adapter,
      getSelf: () => this.#core.self,
      version: String(ctx.manifest.version ?? "1.0.0")
    }, ctx.log);
    this.#captureStatus = {
      phase: "waiting-wrapper",
      message: "\u7B49\u5F85 QQ wrapper.node \u52A0\u8F7D",
      self: null,
      wrapperPath: null,
      sessionCaptured: false,
      updatedAt: Date.now()
    };
    this.#capture = new QQSessionCapture(ctx.log, {
      onSession: (session, self) => this.#onSession(session, self),
      onOffline: (reason) => this.#onOffline(reason),
      onStatus: (status) => {
        this.#captureStatus = status;
        this.#pushStatus();
      }
    });
  }
  start() {
    this.#registerIpc();
    void this.#startTransports();
    this.#capture.start();
    this.#ctx.log.info("[onebot] plugin loaded; waiting for QQ login");
    this.#pushStatus();
  }
  async stop() {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#capture.stop();
    } catch {
    }
    if (this.#adapter) {
      try {
        await this.#adapter.stop();
      } catch {
      }
      this.#adapter = null;
    }
    await this.#core.close();
  }
  #registerIpc() {
    this.#ctx.ipc.handle("status", () => this.#snapshot());
    this.#ctx.ipc.handle("config.get", () => publicConfig(this.#config));
    this.#ctx.ipc.handle("config.apply", async (_event, raw) => {
      this.#applyQueue = this.#applyQueue.catch(() => void 0).then(() => this.#applyConfig(raw));
      return this.#applyQueue;
    });
    this.#ctx.ipc.handle("transports.reload", async () => {
      this.#applyQueue = this.#applyQueue.catch(() => void 0).then(async () => {
        await this.#startTransports();
        return this.#snapshot();
      });
      return this.#applyQueue;
    });
  }
  async #applyConfig(raw) {
    const next = normalizeConfig(raw);
    this.#config = next;
    this.#ctx.config.set(next);
    this.#core.setHeartbeatInterval(next.heartbeatInterval);
    this.#adapter?.setRuntimeOptions({
      reportSelfMessage: next.reportSelfMessage,
      messageFormat: next.messageFormat,
      emitRawEvents: next.emitRawEvents
    });
    await this.#startTransports();
    this.#ctx.log.info("[onebot] configuration saved and transports reloaded");
    this.#pushStatus();
    return { ok: true, config: publicConfig(next), status: this.#snapshot() };
  }
  async #startTransports() {
    if (this.#closed) return;
    if (!this.#config.accessToken) {
      const publicHosts = [this.#config.http.host, this.#config.ws.host].filter((host) => host && !["127.0.0.1", "localhost", "::1", "[::1]"].includes(host));
      if (publicHosts.length) {
        this.#ctx.log.warn(`[onebot] no access token configured while binding non-loopback host(s): ${publicHosts.join(", ")}`);
      }
    }
    const transports = [];
    if (this.#config.http.enabled) {
      transports.push(new HttpApiTransport(this.#config.http, this.#config.accessToken, this.#core, this.#ctx.log, String(this.#ctx.manifest.version ?? "1.0.0")));
    }
    if (this.#config.ws.enabled) {
      transports.push(new WsServerTransport(this.#config.ws, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    if (this.#config.reverseWs.enabled) {
      transports.push(new ReverseWsTransport(this.#config.reverseWs, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    if (this.#config.reverseHttp.enabled) {
      transports.push(new ReverseHttpTransport(this.#config.reverseHttp, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    try {
      await this.#core.replaceTransports(transports);
      this.#lastError = null;
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.#ctx.log.error("[onebot] transports reload failed", error);
    }
  }
  async #onSession(session, self) {
    if (this.#closed) return;
    if (this.#adapter) {
      try {
        await this.#adapter.stop();
      } catch {
      }
      this.#adapter = null;
    }
    this.#core.setSelf(null);
    const adapter = new QQAdapter(session, self, this.#ctx.log, {
      reportSelfMessage: this.#config.reportSelfMessage,
      messageFormat: this.#config.messageFormat,
      emitRawEvents: this.#config.emitRawEvents,
      tempDir: import_node_path2.default.join(this.#ctx.paths.data, "tmp"),
      onEvent: (event) => {
        void this.#core.emitEvent(event);
      },
      onOffline: (reason) => this.#onOffline(reason)
    });
    try {
      await adapter.start();
      if (this.#closed) {
        await adapter.stop();
        return;
      }
      this.#adapter = adapter;
      const selfInfo = {
        user_id: Number(self.uin) || 0,
        nickname: adapter.self.nick || self.nick || ""
      };
      this.#core.setSelf(selfInfo);
      this.#lastError = null;
      this.#ctx.log.info(`[onebot] ready as ${selfInfo.user_id}; OneBot transports active`);
      this.#pushStatus();
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.#ctx.log.error("[onebot] unable to attach QQ message service", error);
      try {
        await adapter.stop();
      } catch {
      }
      throw error;
    }
  }
  #onOffline(reason) {
    this.#core.setSelf(null);
    this.#lastError = reason;
    const adapter = this.#adapter;
    this.#adapter = null;
    if (adapter) void adapter.stop();
    this.#ctx.log.warn(`[onebot] QQ offline: ${reason}`);
    this.#pushStatus();
  }
  #snapshot() {
    const host = readHostInfo(this.#ctx);
    const self = this.#adapter?.self ?? this.#captureStatus.self;
    return {
      pacman: {
        running: true,
        name: "PacmanNTQQ",
        apiVersion: this.#ctx.apiVersion,
        plugin: {
          slug: this.#ctx.slug,
          version: String(this.#ctx.manifest.version ?? "0.0.0"),
          description: String(this.#ctx.manifest.description ?? "")
        },
        loaderVersion: String(host.loaderVersion ?? ""),
        qqVersion: String(host.qqVersion ?? this.#ctx.electron.app.getVersion?.() ?? ""),
        dataRoot: this.#ctx.paths.root,
        pluginData: this.#ctx.paths.data,
        versions: {
          electron: process.versions.electron ?? "",
          chrome: process.versions.chrome ?? "",
          node: process.versions.node
        }
      },
      qq: {
        ...this.#captureStatus,
        self: self ? { uin: self.uin, uid: self.uid, nick: self.nick } : null,
        adapterReady: Boolean(this.#adapter)
      },
      onebot: {
        ...this.#core.getStatus(),
        self: this.#core.self
      },
      configPath: this.#ctx.config.path,
      lastError: this.#lastError,
      uptime: process.uptime()
    };
  }
  #pushStatus() {
    try {
      this.#ctx.ipc.broadcast("onebot:status", this.#snapshot());
    } catch {
    }
  }
};
var plugin = null;
async function onLoad(ctx) {
  plugin = new OneBotPlugin(ctx);
  plugin.start();
  ctx.onCleanup(() => {
    const instance = plugin;
    plugin = null;
    void instance?.stop();
  });
  ctx.hooks.on("onBeforeQuit", () => {
    void plugin?.stop();
  });
}
async function onUnload() {
  await plugin?.stop();
  plugin = null;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  onLoad,
  onUnload
});
