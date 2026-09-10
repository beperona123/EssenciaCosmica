import postgres from '@prisma/orm-postgres/runtime';
import endContract from '../../snapshots/bcccc48275762ee58be40f3a38715a6193224b010cfc0f90cab3c9a94236c74e/contract.json' with { type: 'json' };

const rawContractJson = ('default' in endContract) ? (endContract as any).default : endContract;
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

export const db = postgres({
  contractJson,
  url: 'postgres://dummy:dummy@localhost/dummy',
});
