import { refreshCatalogueKnowledge } from '../src/lib/catalogueKnowledge.js';

const result = await refreshCatalogueKnowledge();
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
