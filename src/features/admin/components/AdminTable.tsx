import React from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/reusable/ui/table';

interface AdminTableProps {
  columns: string[];
  data: any[];
  renderRow: (item: any) => React.ReactNode;
}

export function AdminTable({ columns, data, renderRow }: AdminTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((col, index) => (
            <TableHead key={index}>{col}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.length === 0 ? (
          <TableRow>
            <TableCell colSpan={columns.length} className="text-center text-muted-foreground h-24">
              Nenhum registro encontrado.
            </TableCell>
          </TableRow>
        ) : (
          data.map((item) => renderRow(item))
        )}
      </TableBody>
    </Table>
  );
}
