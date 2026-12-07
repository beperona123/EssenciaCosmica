"use client";

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Typography } from '@/reusable/ui/typography';
import { Input } from '@/reusable/ui/input';
import { EditableSection } from '@/reusable/ui/EditableSection';
import { LOCKED_FIELD_CLASS } from '@/reusable/ui/form-inputs/lockedField';
import {
  EditableCpfInput,
  EditableFieldItem,
  EditableInput,
  EditablePhoneInput,
} from '@/reusable/ui/EditableField';
import { personalInfoSchema, PersonalInfoData } from '../schemas/profile.schema';
import { FeedbackModal } from '@/reusable/ui/FeedbackModal';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from '@/reusable/ui/form';
import { getProfileAction, updatePersonalDataAction } from '@/actions/profileActions';
import { useProfileContext } from '../pages/ProfileShell';
import { ProfileDataSkeleton } from '@/reusable/skeleton/CustomerSkeletons';

const EMPTY_PROFILE: PersonalInfoData = { firstName: '', lastName: '', cpf: '', phone: '', email: '' };

interface PersonalInfoSectionProps {
  /** Optional override for tests / callers that already hold the data. When
   *  omitted the component loads the signed-in user's real profile. */
  initialData?: PersonalInfoData;
  onSave?: (data: PersonalInfoData) => void;
  /** `GOOGLE` accounts are told their e-mail comes from Google. */
  authProvider?: string;
}

export function PersonalInfoSection({ initialData, onSave, authProvider }: PersonalInfoSectionProps) {
  const [isEditing, setIsEditing] = useState(false);
  const profileContext = useProfileContext();
  const [isLoadingLocal, setIsLoadingLocal] = useState(!initialData && !profileContext?.profile);

  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm?: () => void | Promise<unknown>;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
    type?: 'success' | 'error' | 'info';
  }>({ isOpen: false, title: '', message: '', type: 'info' });

  const form = useForm<PersonalInfoData>({
    resolver: zodResolver(personalInfoSchema),
    defaultValues: initialData ?? profileContext?.profile ?? EMPTY_PROFILE,
  });

  const { reset } = form;
  useEffect(() => {
    if (initialData) return;
    if (profileContext?.profile) {
      reset(profileContext.profile);
      return;
    }
    let active = true;
    const fetchProfile = profileContext
      ? profileContext.loadProfile()
      : getProfileAction().then((res) => ('data' in res ? { ...EMPTY_PROFILE, ...res.data } : null));

    void fetchProfile
      .then((data) => {
        if (active && data) {
          reset(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingLocal(false);
      });
    return () => { active = false; };
  }, [initialData, reset, profileContext]);

  const onSubmit = (data: PersonalInfoData) => {
    setModalState({
      isOpen: true,
      title: 'Salvar alterações?',
      message: 'Tem certeza que deseja salvar as alterações feitas nos seus dados?',
      confirmText: 'Confirmar',
      cancelText: 'Cancelar',
      type: 'info',
      onCancel: () => setModalState(prev => ({ ...prev, isOpen: false })),
      onConfirm: () =>
        // Feedback only after the real mutation resolves.
        updatePersonalDataAction({
          name: `${data.firstName} ${data.lastName}`,
          phone: data.phone,
          cpf: data.cpf,
        }).then(res => {
          if ('error' in res) {
            setModalState({
              isOpen: true,
              title: 'Erro',
              message: res.error,
              confirmText: 'OK',
              type: 'error',
              onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
              onCancel: undefined,
            });
          } else {
            if (onSave) onSave(data);
            profileContext?.setProfile(data);
            // The saved values become the new baseline, so nothing reads as "alterado".
            reset(data);
            setIsEditing(false);
            setModalState({
              isOpen: true,
              title: 'Dados atualizados',
              message: 'Seus dados foram atualizados com sucesso.',
              confirmText: 'OK',
              type: 'success',
              onConfirm: () => setModalState(prev => ({ ...prev, isOpen: false })),
              onCancel: undefined,
            });
          }
        }),
    });
  };

  if (isLoadingLocal && !initialData && !profileContext?.profile) {
    return <ProfileDataSkeleton />;
  }

  return (
    <div className="w-full flex flex-col gap-6 lg:max-w-6xl">
      <EditableSection
        id="personal-data"
        title="Dados pessoais"
        editingTitle="Editando dados pessoais"
        editLabel="Editar dados pessoais"
        description="Mantenha seus dados sempre atualizados."
        isEditing={isEditing}
        onEditingChange={setIsEditing}
        isDirty={form.formState.isDirty}
        onDiscard={() => reset()}
      >
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <FormField
                control={form.control}
                name="firstName"
                render={({ field }) => (
                  <EditableFieldItem label="Nome">
                    <EditableInput {...field} />
                  </EditableFieldItem>
                )}
              />
              <FormField
                control={form.control}
                name="lastName"
                render={({ field }) => (
                  <EditableFieldItem label="Sobrenome">
                    <EditableInput {...field} />
                  </EditableFieldItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="cpf"
              render={({ field }) => (
                <EditableFieldItem label="CPF">
                  <EditableCpfInput {...field} />
                </EditableFieldItem>
              )}
            />

            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <EditableFieldItem label="Telefone">
                  <EditablePhoneInput {...field} />
                </EditableFieldItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem className="text-umber">
                  <FormLabel className="font-label text-umber">E-mail</FormLabel>
                  {/* Locked like the CEP's city/UF: never part of this form. */}
                  <FormControl locked lockedNote="Não pode ser alterado aqui.">
                    <Input variant="readOnlyView" readOnly className={LOCKED_FIELD_CLASS.light} {...field} />
                  </FormControl>
                  <Typography as="span" variant="label" color="light-bg" className="normal-case tracking-normal text-umber">
                    {authProvider === 'GOOGLE'
                      ? 'Seu e-mail vem da sua conta Google.'
                      : 'Para alterar seu e-mail, entre em contato com o suporte.'}
                  </Typography>
                </FormItem>
              )}
            />

            <EditableSection.Actions saveLabel="Salvar alterações" isSaving={form.formState.isSubmitting} />
          </form>
        </Form>
      </EditableSection>

      <FeedbackModal
        isOpen={modalState.isOpen}
        onClose={() => setModalState(prev => ({ ...prev, isOpen: false }))}
        title={modalState.title}
        message={modalState.message}
        onConfirm={modalState.onConfirm}
        onCancel={modalState.onCancel}
        confirmText={modalState.confirmText}
        cancelText={modalState.cancelText}
        type={modalState.type}
      />
    </div>
  );
}
