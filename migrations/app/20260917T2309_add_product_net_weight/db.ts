import postgres from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract';
import endContract from '../../snapshots/0e1861cd0ca486a65c3de3446cef15a2ac32c5145d18dbaa9d2fc80bbeb4ebd2/contract.json' with { type: 'json' };

const rawContractJson = ('default' in endContract) ? (endContract as any).default : endContract;
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

export const db = postgres<Contract>({
  contractJson,
  url: 'postgres://dummy:dummy@localhost/dummy',
});
