import { pathToFileURL } from 'node:url';
import { audit } from '../../../apps/neoscan/web/registry-audit.mjs';
export * from '../../../apps/neoscan/web/registry-audit.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await audit();
  console.log(JSON.stringify(result, null, 2));
  if (result.readiness !== 'read_only_baseline_verified') process.exitCode = 1;
}
