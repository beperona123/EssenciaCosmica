import postgres from '@prisma/orm-postgres/runtime';
import type { Contract } from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract';
import endContract from '../../snapshots/e5a36e1f5afdd90a9b89105c95b70ddf5d8aa8b99340685ee6b993fdc1e7b448/contract.json' with { type: 'json' };

const rawContractJson = ('default' in endContract) ? (endContract as any).default : endContract;
const contractJson = JSON.parse(JSON.stringify(rawContractJson));

export const db = postgres<Contract>({
  contractJson,
  url: 'postgres://dummy:dummy@localhost/dummy',
});
