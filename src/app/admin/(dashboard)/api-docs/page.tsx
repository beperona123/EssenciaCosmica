import { AdminPageHeader } from '@/features/admin/components/AdminPageHeader';
import { SwaggerDocsView } from '@/features/admin/components/SwaggerDocsView';
import { Typography } from '@/reusable/ui/typography';

export default function AdminApiDocsPage() {
  return (
    <div className="space-y-4">
      <AdminPageHeader title="Documentação da API (OpenAPI / Swagger)" />
      <Typography variant="body" color="light-bg" className="text-muted-foreground">
        Referência interativa de todos os endpoints HTTP em src/app/api/** (OpenAPI 3.1).
      </Typography>
      <SwaggerDocsView specUrl="/api/openapi.json" />
    </div>
  );
}
