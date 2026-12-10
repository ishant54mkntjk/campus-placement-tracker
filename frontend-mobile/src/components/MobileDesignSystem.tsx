import type { ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

export function formatMobileDate(iso?: string): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatMobileDateTime(iso?: string): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getCompanyInitials(companyName?: string): string {
  const cleaned = (companyName ?? '').trim();
  if (!cleaned) return 'CP';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

export function getBadgeColors(status: string): {
  bg: string;
  border: string;
  text: string;
} {
  switch (status.toUpperCase()) {
    case 'OPEN':
    case 'ACTIVE':
    case 'SUCCEEDED':
    case 'SUCCESSFUL':
    case 'SELECTED':
    case 'OFFER_ISSUED':
    case 'COMPLETED':
    case 'LOGIN_SUCCEEDED':
    case 'PAYMENT_SUCCEEDED':
      return { bg: '#ECFDF5', border: '#A7F3D0', text: '#047857' };
    case 'PENDING':
    case 'PENDING_APPROVAL':
    case 'SHORTLISTED':
    case 'INTERVIEW_SCHEDULED':
    case 'LOGIN_OTP_REQUESTED':
      return { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' };
    case 'FAILED':
    case 'REJECTED':
    case 'DISABLED':
    case 'CLOSED':
    case 'CANCELLED':
    case 'PAYMENT_FAILED':
    case 'LOGIN_FAILED':
      return { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C' };
    case 'REFUNDED':
    case 'PAYMENT_REFUNDED':
      return { bg: '#F5F3FF', border: '#DDD6FE', text: '#6D28D9' };
    default:
      return { bg: '#F8FAFC', border: '#E2E8F0', text: '#475569' };
  }
}

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const colors = getBadgeColors(status);
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: colors.bg, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.badgeText, { color: colors.text }]}>
        {label ?? status}
      </Text>
    </View>
  );
}

export function SectionTabs<T extends string>({
  tabs,
  activeTab,
  onSelect,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  activeTab: T;
  onSelect: (id: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabRow}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(tab.id)}
            style={[styles.tabPill, active ? styles.tabPillActive : null]}
          >
            <Text
              style={[styles.tabText, active ? styles.tabTextActive : null]}
            >
              {tab.label}
              {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  onPress,
}: {
  label: string;
  value: string | number;
  hint?: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      style={styles.kpiCard}
    >
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue}>{String(value)}</Text>
      {hint ? <Text style={styles.kpiHint}>{hint}</Text> : null}
    </Pressable>
  );
}

export function LoadingSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View style={styles.skeletonGroup}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={idx} style={styles.skeletonBox} />
      ))}
    </View>
  );
}

export function EmptyState({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.emptyBox}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.dialogCard}>
          <Text style={styles.dialogTitle}>{title}</Text>
          <Text style={styles.dialogMessage}>{message}</Text>
          <View style={styles.dialogActions}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onCancel}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>{cancelLabel}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onConfirm}
              style={[
                styles.primaryBtn,
                destructive ? styles.dangerBtn : null,
                busy ? styles.disabledBtn : null,
              ]}
            >
              <Text style={styles.primaryBtnText}>
                {busy ? 'Working...' : confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function DetailModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.sheetBackdrop}>
        <View style={styles.sheetCard}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dialogTitle}>{title}</Text>
              {subtitle ? (
                <Text style={styles.sheetSubtitle}>{subtitle}</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close details"
              onPress={onClose}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.sheetBody}>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 11, fontWeight: '600' },
  tabRow: { gap: 8, paddingVertical: 4 },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabPillActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  tabText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  tabTextActive: { color: '#FFFFFF' },
  kpiCard: {
    flex: 1,
    minWidth: '46%',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#FFFFFF',
    gap: 4,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  kpiValue: { fontSize: 20, fontWeight: '700', color: '#0F172A' },
  kpiHint: { fontSize: 11, color: '#64748B' },
  skeletonGroup: { gap: 10 },
  skeletonBox: {
    height: 64,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    gap: 4,
  },
  emptyTitle: { fontSize: 14, fontWeight: '600', color: '#334155' },
  emptySubtitle: { fontSize: 12, color: '#64748B', textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  dialogCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dialogTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  dialogMessage: { fontSize: 13, color: '#475569', lineHeight: 19 },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
  },
  secondaryBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  primaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  dangerBtn: { backgroundColor: '#DC2626' },
  disabledBtn: { opacity: 0.5 },
  primaryBtnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '85%',
    padding: 18,
    gap: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  sheetSubtitle: { fontSize: 12, color: '#64748B', marginTop: 2 },
  sheetBody: { maxHeight: 460 },
});
