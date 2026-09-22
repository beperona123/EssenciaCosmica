import postgres from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract';
import endContract from '../../snapshots/9db2754652aef0eff065727d8fe6d67159e79deee24a50c5ffad1e02624ba458/contract.json' with { type: 'json' };

const rawContractJson = ('default' in endContract) ? (endContract as any).default : endContract;
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

export const db = postgres<Contract>({
  contractJson,
  url: 'postgres://dummy:dummy@localhost/dummy',
});
