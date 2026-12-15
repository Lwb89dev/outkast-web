// CLI only, never a backend. Default output needs ordinary Nginx; the optional
// index requires an explicitly supplied existing HTTP njs module, CA and resolver.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
const safe = (value) => {
  if (!value || /[\r\n\x00"$;{}\\]/.test(value)) throw new Error("Unsafe Nginx configuration value");
  return value;
};
export function renderStaticConfig({ dist = "dist", port = 4188, njsModule, caBundle, resolver } = {}) {
  if (!Number.isInteger(Number(port)) || port < 1 || port > 65535) throw new Error("Invalid port");
  port = Number(port);
  let conf = readFileSync(new URL("../deploy/nginx.conf", import.meta.url), "utf8")
    .replaceAll("__DIST__", safe(resolve(dist))).replaceAll("__PORT__", String(port));
  if (njsModule) {
    if (!caBundle || !resolver || !/^[0-9a-fA-F.:\[\] ]+$/.test(resolver))
      throw new Error("The index needs a trusted CA bundle and an explicit numeric DNS resolver");
    conf = `load_module "${safe(resolve(njsModule))}";\n` + conf;
    const handler = safe(fileURLToPath(new URL("../deploy/profile-counts.js", import.meta.url)));
    conf = conf.replace("# __INDEX_HTTP__", `js_engine qjs;
  js_path "${dirname(handler)}";
  js_import follower_index from "${handler}";
  js_shared_dict_zone zone=follower_cache:1m timeout=5m evict;
  js_shared_dict_zone zone=follower_control:128k timeout=15m;
  resolver ${safe(resolver)} valid=300s;
  resolver_timeout 2s;
  js_fetch_trusted_certificate "${safe(resolve(caBundle))}";
  js_fetch_verify on;
  js_fetch_protocols TLSv1.2 TLSv1.3;
  js_fetch_max_response_buffer_size 16k;
  js_fetch_buffer_size 4k;
  js_fetch_timeout 2s;`);
    conf = conf.replace("# __INDEX_HANDLER__\n      return 503 '{}';", "js_content follower_index.handle;");
  } else if (caBundle || resolver) throw new Error("Supply --njs-module to enable the index");
  return conf;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = {}, names = { "--dist": "dist", "--port": "port", "--njs-module": "njsModule", "--ca-bundle": "caBundle", "--resolver": "resolver" };
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = names[process.argv[i]], value = process.argv[i + 1];
    if (!key || !value) throw new Error("Expected --dist, --port, --njs-module, --ca-bundle or --resolver and a value");
    options[key] = value;
  }
  process.stdout.write(renderStaticConfig(options));
}
