import type { PutAdminApiInfraConfigUpdateBody } from '@/api/generated/model/putAdminApiInfraConfigUpdateBody';

export interface ConfigUpdateFormValues {
  id: number;
  category: string;
  name: string;
  value: string;
  visible: boolean;
  remark: string;
}

export function buildConfigUpdatePayload(
  form: ConfigUpdateFormValues,
  wasHidden: boolean
): PutAdminApiInfraConfigUpdateBody {
  const shouldIncludeValue = !wasHidden || form.visible || form.value.trim().length > 0;
  return {
    id: form.id,
    category: form.category,
    name: form.name,
    ...(shouldIncludeValue ? { value: form.value } : {}),
    visible: form.visible,
    remark: form.remark,
  };
}
