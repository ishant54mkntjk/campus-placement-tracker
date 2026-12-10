import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  DetailModal,
  EmptyState,
  StatusBadge,
  formatMobileDate,
  formatMobileDateTime,
} from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  formatInr,
  formatMobilePaymentAmount,
  isSucceededPaymentStatus,
  refundMobilePayment,
  shortenReference,
  type MobilePaymentItem,
  type MobilePaymentStatus,
} from '@/services/payments-api';

const STATUS_FILTERS: Array<'ALL' | MobilePaymentStatus> = [
  'ALL',
  'SUCCEEDED',
  'PENDING',
  'FAILED',
  'REFUNDED',
];

export function TpoPaymentsSection({
  payments,
  onPaymentsChange,
}: {
  payments: MobilePaymentItem[];
  onPaymentsChange: (
    updater: (prev: MobilePaymentItem[]) => MobilePaymentItem[],
  ) => void;
}) {
  const [defaultRefundReason, setDefaultRefundReason] = useState(
    'Drive cancelled by TPO',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MobilePaymentStatus>(
    'ALL',
  );
  const [dateFilter, setDateFilter] = useState('');

  const [pendingRefund, setPendingRefund] = useState<MobilePaymentItem | null>(
    null,
  );
  const [modalRefundReason, setModalRefundReason] = useState(
    'Drive cancelled by TPO',
  );
  const [selectedTx, setSelectedTx] = useState<MobilePaymentItem | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'SUCCEEDED') {
          if (!isSucceededPaymentStatus(p.status)) return false;
        } else if (p.status !== statusFilter) {
          return false;
        }
      }
      if (dateFilter.trim() && !p.createdAt.startsWith(dateFilter.trim())) {
        return false;
      }
      if (!q) return true;
      return (
        p.driveId.toLowerCase().includes(q) ||
        (p.driveTitle ?? '').toLowerCase().includes(q) ||
        (p.recruiterEmail ?? '').toLowerCase().includes(q) ||
        (p.recruiterId ?? p.recruiterUserId ?? '').toLowerCase().includes(q) ||
        p.razorpayOrderId.toLowerCase().includes(q)
      );
    });
  }, [payments, searchQuery, statusFilter, dateFilter]);

  const handleConfirmRefund = async () => {
    if (!pendingRefund || busyPaymentId) return;
    const reason = modalRefundReason.trim();
    if (reason.length < 3) {
      setErrorMsg('Refund reason must be at least 3 characters.');
      return;
    }
    setBusyPaymentId(pendingRefund.paymentId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await refundMobilePayment(pendingRefund.paymentId, reason);
      onPaymentsChange((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setStatusMsg(`Refunded payment ${pendingRefund.paymentId}.`);
      setPendingRefund(null);
    } catch (err) {
      setPendingRefund(null);
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Refund failed.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>
        Recruiter Drive Payments (Razorpay Test Mode)
      </Text>
      <Text style={styles.sub}>
        Student applications remain 100% free. Monitor recruiter participation
        fees and process refunds.
      </Text>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Default Refund Reason</Text>
        <TextInput
          accessibilityLabel="Default Refund Reason"
          value={defaultRefundReason}
          onChangeText={setDefaultRefundReason}
          style={styles.input}
        />
      </View>

      <View style={styles.twoCol}>
        <TextInput
          accessibilityLabel="Search payments"
          placeholder="Drive, recruiter, order ID..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={[styles.input, { flex: 1 }]}
        />
        <TextInput
          accessibilityLabel="Filter payments by date"
          placeholder="YYYY-MM-DD"
          value={dateFilter}
          onChangeText={setDateFilter}
          style={[styles.input, { width: 120 }]}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f;
          return (
            <Pressable
              key={f}
              accessibilityRole="button"
              onPress={() => setStatusFilter(f)}
              style={[
                styles.filterPill,
                active ? styles.filterPillActive : null,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  active ? styles.filterTextActive : null,
                ]}
              >
                {f}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}

      {filteredPayments.length === 0 ? (
        <EmptyState
          title="No payments recorded yet"
          subtitle="Recruiter participation fee transactions will appear here."
        />
      ) : (
        filteredPayments.map((p) => (
          <View key={p.paymentId} style={styles.card}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>
                  {p.driveTitle ?? `Drive ${p.driveId}`}
                </Text>
                <Text style={styles.sub}>
                  {p.recruiterEmail ?? p.recruiterId ?? p.recruiterUserId}
                </Text>
              </View>
              <StatusBadge status={p.status} />
            </View>
            <Text style={styles.meta}>
              {formatInr(formatMobilePaymentAmount(p))} · Order{' '}
              {shortenReference(p.razorpayOrderId)} ·{' '}
              {formatMobileDate(p.createdAt)}
            </Text>
            <View style={styles.actionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedTx(p)}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>View Details</Text>
              </Pressable>
              {isSucceededPaymentStatus(p.status) ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busyPaymentId === p.paymentId}
                  onPress={() => {
                    setModalRefundReason(defaultRefundReason);
                    setPendingRefund(p);
                  }}
                  style={styles.amberBtn}
                >
                  <Text style={styles.btnText}>Refund</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))
      )}

      {/* Refund Confirmation Modal */}
      <Modal
        visible={Boolean(pendingRefund)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!busyPaymentId) setPendingRefund(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.heading}>Confirm Refund</Text>
            {pendingRefund ? (
              <Text style={styles.sub}>
                Refund {formatInr(formatMobilePaymentAmount(pendingRefund))} for{' '}
                {pendingRefund.driveTitle ?? pendingRefund.driveId} (
                {pendingRefund.recruiterEmail ?? pendingRefund.recruiterUserId}
                )?
              </Text>
            ) : null}
            <Text style={styles.label}>Refund Reason</Text>
            <TextInput
              accessibilityLabel="Modal Refund Reason"
              value={modalRefundReason}
              onChangeText={setModalRefundReason}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={Boolean(busyPaymentId)}
                onPress={() => setPendingRefund(null)}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={Boolean(busyPaymentId)}
                onPress={() => void handleConfirmRefund()}
                style={styles.amberBtn}
              >
                <Text style={styles.btnText}>
                  {busyPaymentId ? 'Refunding...' : 'Confirm Refund'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Transaction Details Modal */}
      <DetailModal
        visible={Boolean(selectedTx)}
        title="Payment Details"
        subtitle={selectedTx?.driveTitle ?? selectedTx?.driveId}
        onClose={() => setSelectedTx(null)}
      >
        {selectedTx ? (
          <View style={styles.detailList}>
            <Text style={styles.detailItem}>Status: {selectedTx.status}</Text>
            <Text style={styles.detailItem}>
              Amount: {formatInr(formatMobilePaymentAmount(selectedTx))} (
              {selectedTx.currency})
            </Text>
            <Text style={styles.detailItem}>
              Recruiter:{' '}
              {selectedTx.recruiterEmail ??
                selectedTx.recruiterId ??
                selectedTx.recruiterUserId}
            </Text>
            <Text style={styles.detailItem}>
              Razorpay Order ID: {selectedTx.razorpayOrderId}
            </Text>
            <Text style={styles.detailItem}>
              Razorpay Payment ID:{' '}
              {selectedTx.razorpayPaymentId ?? 'Not available'}
            </Text>
            {selectedTx.refundId ? (
              <Text style={styles.detailItem}>
                Refund ID: {selectedTx.refundId}
              </Text>
            ) : null}
            {selectedTx.refundReason ? (
              <Text style={styles.detailItem}>
                Refund Reason: {selectedTx.refundReason}
              </Text>
            ) : null}
            {selectedTx.failureReason ? (
              <Text style={styles.error}>
                Failure Reason: {selectedTx.failureReason}
              </Text>
            ) : null}
            <Text style={styles.detailItem}>
              Created: {formatMobileDateTime(selectedTx.createdAt)}
            </Text>
            <Text style={styles.detailItem}>
              Updated: {formatMobileDateTime(selectedTx.updatedAt)}
            </Text>
          </View>
        ) : null}
      </DetailModal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  heading: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: 12, color: '#64748B' },
  meta: { fontSize: 12, color: '#334155' },
  error: { fontSize: 12, color: '#DC2626' },
  success: { fontSize: 12, color: '#047857' },
  fieldGroup: { gap: 4 },
  label: { fontSize: 12, fontWeight: '600', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  filterRow: { gap: 6 },
  filterPill: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#FFFFFF',
  },
  filterPillActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  filterText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  filterTextActive: { color: '#FFFFFF' },
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  amberBtn: {
    backgroundColor: '#D97706',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  btnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    gap: 10,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  detailList: { gap: 8 },
  detailItem: { fontSize: 13, color: '#334155' },
});
