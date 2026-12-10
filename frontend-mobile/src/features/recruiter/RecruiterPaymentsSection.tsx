import { useMemo, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ConfirmDialog,
  DetailModal,
  EmptyState,
  KpiCard,
  StatusBadge,
  formatMobileDate,
  formatMobileDateTime,
  getCompanyInitials,
} from '@/components/MobileDesignSystem';
import { MobileApiError } from '@/services/auth-api';
import {
  computeMobilePaymentSummary,
  createMobilePaymentOrder,
  failMobilePayment,
  fetchMobilePayments,
  formatInr,
  formatMobilePaymentAmount,
  isSucceededPaymentStatus,
  shortenReference,
  verifyMobilePayment,
  type MobilePaymentItem,
  type MobilePaymentStatus,
} from '@/services/payments-api';
import type { MobileDriveItem } from '@/services/placement-api';

const DEFAULT_PARTICIPATION_FEE_INR = 5000;
const STATUS_FILTERS: Array<'ALL' | MobilePaymentStatus> = [
  'ALL',
  'SUCCEEDED',
  'PENDING',
  'FAILED',
  'REFUNDED',
];

function getLatestDrivePayment(
  driveId: string,
  payments: MobilePaymentItem[],
): MobilePaymentItem | undefined {
  const list = payments
    .filter((p) => p.driveId === driveId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return list.find((p) => isSucceededPaymentStatus(p.status)) ?? list[0];
}

export function RecruiterPaymentsSection({
  drives,
  payments,
  nextCursor,
  onPaymentsChange,
  onNextCursorChange,
}: {
  drives: MobileDriveItem[];
  payments: MobilePaymentItem[];
  nextCursor?: string;
  onPaymentsChange: (
    updater: (prev: MobilePaymentItem[]) => MobilePaymentItem[],
  ) => void;
  onNextCursorChange: (cursor?: string) => void;
}) {
  const [creatingDriveId, setCreatingDriveId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [pendingCancel, setPendingCancel] = useState<MobilePaymentItem | null>(
    null,
  );
  const [selectedTx, setSelectedTx] = useState<MobilePaymentItem | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<{
    payment: MobilePaymentItem;
    razorpayOrderId: string;
    driveTitle: string;
  } | null>(null);
  const [rpPaymentId, setRpPaymentId] = useState('');
  const [rpSignature, setRpSignature] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MobilePaymentStatus>(
    'ALL',
  );
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const summary = useMemo(
    () => computeMobilePaymentSummary(payments),
    [payments],
  );

  const driveById = useMemo(() => {
    const map = new Map<string, MobileDriveItem>();
    for (const d of drives) map.set(d.driveId, d);
    return map;
  }, [drives]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'ALL' ||
    sortOrder !== 'newest';

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = payments.filter((p) => {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'SUCCEEDED') {
          if (!isSucceededPaymentStatus(p.status)) return false;
        } else if (p.status !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      const drive = driveById.get(p.driveId);
      return (
        p.driveId.toLowerCase().includes(q) ||
        (p.driveTitle ?? '').toLowerCase().includes(q) ||
        (drive?.companyName ?? '').toLowerCase().includes(q) ||
        p.razorpayOrderId.toLowerCase().includes(q) ||
        (p.razorpayPaymentId ?? '').toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      const diff =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === 'newest' ? -diff : diff;
    });
  }, [payments, searchQuery, statusFilter, sortOrder, driveById]);

  const handleStartPayment = async (drive: MobileDriveItem) => {
    if (creatingDriveId) return;
    const latest = getLatestDrivePayment(drive.driveId, payments);
    if (
      latest &&
      (isSucceededPaymentStatus(latest.status) ||
        latest.status === 'PENDING' ||
        latest.status === 'REFUNDED')
    ) {
      return;
    }

    const feeInr = drive.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
    setCreatingDriveId(drive.driveId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await createMobilePaymentOrder(drive.driveId, feeInr);
      onPaymentsChange((prev) => [res.payment, ...prev]);
      setRpPaymentId('');
      setRpSignature('');
      setCheckoutOrder({
        payment: res.payment,
        razorpayOrderId: res.razorpayOrder.id,
        driveTitle: res.payment.driveTitle ?? drive.title,
      });
      setStatusMsg(
        `Created Razorpay Test Order ${res.razorpayOrder.id} for ${formatInr(formatMobilePaymentAmount(res.payment))}.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to create payment order.',
      );
    } finally {
      setCreatingDriveId(null);
    }
  };

  const handleVerifyCheckout = async () => {
    if (!checkoutOrder || verifying) return;
    if (!rpPaymentId.trim() || !rpSignature.trim()) {
      setErrorMsg('Enter both Razorpay Payment ID and Signature to verify.');
      return;
    }
    setVerifying(true);
    setErrorMsg(null);
    try {
      const res = await verifyMobilePayment({
        paymentId: checkoutOrder.payment.paymentId,
        razorpayOrderId: checkoutOrder.razorpayOrderId,
        razorpayPaymentId: rpPaymentId.trim(),
        razorpaySignature: rpSignature.trim(),
      });
      onPaymentsChange((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setCheckoutOrder(null);
      setStatusMsg('Payment verified successfully.');
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Payment signature verification failed.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleDismissCheckout = async () => {
    if (!checkoutOrder || verifying) return;
    const target = checkoutOrder;
    setVerifying(true);
    setErrorMsg(null);
    try {
      const res = await failMobilePayment({
        paymentId: target.payment.paymentId,
        razorpayOrderId: target.razorpayOrderId,
        reason: 'Checkout cancelled by recruiter',
      });
      onPaymentsChange((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setCheckoutOrder(null);
      setErrorMsg(
        'Payment cancelled before completion. You can retry anytime.',
      );
    } catch (err) {
      setCheckoutOrder(null);
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to cancel checkout.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleConfirmCancelPending = async () => {
    if (!pendingCancel || busyPaymentId) return;
    const target = pendingCancel;
    setBusyPaymentId(target.paymentId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await failMobilePayment({
        paymentId: target.paymentId,
        razorpayOrderId: target.razorpayOrderId,
        reason: 'Cancelled abandoned pending checkout',
      });
      onPaymentsChange((prev) =>
        prev.map((p) =>
          p.paymentId === res.payment.paymentId ? res.payment : p,
        ),
      );
      setPendingCancel(null);
      setStatusMsg(
        `Pending order ${target.razorpayOrderId} cancelled. You can now retry payment.`,
      );
    } catch (err) {
      setPendingCancel(null);
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to cancel pending order.',
      );
    } finally {
      setBusyPaymentId(null);
    }
  };

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetchMobilePayments(nextCursor);
      onPaymentsChange((prev) => {
        const seen = new Set(prev.map((p) => p.paymentId));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.paymentId)) merged.push(item);
        }
        return merged;
      });
      onNextCursorChange(res.nextCursor);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError
          ? err.message
          : 'Unable to load more transactions.',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <View style={styles.section}>
      {/* Compact Header */}
      <View style={styles.headerCard}>
        <View style={styles.headerRow}>
          <Text style={styles.heading}>Payments</Text>
          <StatusBadge status="PENDING" label="Razorpay Test Mode" />
        </View>
        <Text style={styles.sub}>
          Recruiter workspace · Only recruiter participation fees are charged;
          student applications remain free (₹0).
        </Text>
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      {statusMsg ? <Text style={styles.success}>{statusMsg}</Text> : null}

      {/* Financial Overview */}
      <View style={styles.kpiGrid}>
        <KpiCard
          label="Total Paid"
          value={formatInr(summary.totalPaidInr)}
          hint="Verified collections"
        />
        <KpiCard label="Successful" value={summary.succeededCount} />
        <KpiCard label="Pending" value={summary.pendingCount} />
        <KpiCard label="Failed" value={summary.failedCount} />
        <KpiCard
          label="Refunded"
          value={summary.refundedCount}
          hint={
            summary.refundedInr > 0
              ? `${formatInr(summary.refundedInr)} returned`
              : 'Excluded from paid'
          }
        />
      </View>

      {/* Assigned Drives Payment Cards */}
      <Text style={styles.sectionTitle}>Assigned Drives</Text>
      {drives.length === 0 ? (
        <EmptyState
          title="No assigned placement drives yet"
          subtitle="Once assigned by your TPO, drive participation fees appear here."
        />
      ) : (
        drives.map((d) => {
          const latestPay = getLatestDrivePayment(d.driveId, payments);
          const feeInr = d.participationFeeInr ?? DEFAULT_PARTICIPATION_FEE_INR;
          const statusKey = latestPay?.status ?? 'UNPAID';
          return (
            <View key={d.driveId} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.initialsBox}>
                  <Text style={styles.initialsText}>
                    {getCompanyInitials(d.companyName)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{d.title}</Text>
                  <Text style={styles.sub}>{d.companyName}</Text>
                </View>
                <StatusBadge status={statusKey} />
              </View>

              <View style={styles.cardFooter}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.feeText}>{formatInr(feeInr)}</Text>
                  <Text style={styles.meta}>
                    {latestPay
                      ? `Order ${shortenReference(latestPay.razorpayOrderId)} · ${formatMobileDate(latestPay.createdAt)}`
                      : 'No payment attempted yet'}
                  </Text>
                </View>

                {!latestPay ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={creatingDriveId === d.driveId}
                    onPress={() => void handleStartPayment(d)}
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryBtnText}>
                      {creatingDriveId === d.driveId
                        ? 'Creating...'
                        : 'Pay Now'}
                    </Text>
                  </Pressable>
                ) : latestPay.status === 'FAILED' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={creatingDriveId === d.driveId}
                    onPress={() => void handleStartPayment(d)}
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryBtnText}>
                      {creatingDriveId === d.driveId
                        ? 'Creating...'
                        : 'Retry Payment'}
                    </Text>
                  </Pressable>
                ) : latestPay.status === 'PENDING' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busyPaymentId === latestPay.paymentId}
                    onPress={() => setPendingCancel(latestPay)}
                    style={styles.amberOutlineBtn}
                  >
                    <Text style={styles.amberOutlineText}>
                      Cancel Pending Order
                    </Text>
                  </Pressable>
                ) : isSucceededPaymentStatus(latestPay.status) ? (
                  <StatusBadge status="SUCCEEDED" label="Payment Verified" />
                ) : latestPay.status === 'REFUNDED' ? (
                  <StatusBadge status="REFUNDED" label="Refund Completed" />
                ) : null}
              </View>
            </View>
          );
        })
      )}

      {/* Transaction History */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Transaction History</Text>
        {hasActiveFilters ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSearchQuery('');
              setStatusFilter('ALL');
              setSortOrder('newest');
            }}
          >
            <Text style={styles.linkText}>Clear Filters</Text>
          </Pressable>
        ) : null}
      </View>

      <TextInput
        accessibilityLabel="Search transactions"
        placeholder="Search drive, order ID, or payment ID..."
        value={searchQuery}
        onChangeText={setSearchQuery}
        style={styles.input}
      />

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
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
          }
          style={styles.filterPill}
        >
          <Text style={styles.filterText}>
            Sort: {sortOrder === 'newest' ? 'Newest' : 'Oldest'}
          </Text>
        </Pressable>
      </ScrollView>

      {filteredTransactions.length === 0 ? (
        <EmptyState
          title={
            payments.length === 0
              ? 'No transactions recorded yet'
              : 'No transactions match your filters'
          }
          subtitle="Payment records will appear here after initiating a drive payment."
        />
      ) : (
        <>
          {filteredTransactions.map((tx) => (
            <View key={tx.paymentId} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>
                    {tx.driveTitle ??
                      driveById.get(tx.driveId)?.title ??
                      `Drive ${tx.driveId}`}
                  </Text>
                  <Text style={styles.meta}>
                    {formatInr(formatMobilePaymentAmount(tx))} ·{' '}
                    {formatMobileDate(tx.createdAt)} ·{' '}
                    {shortenReference(
                      tx.razorpayPaymentId ?? tx.razorpayOrderId,
                    )}
                  </Text>
                </View>
                <StatusBadge status={tx.status} />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedTx(tx)}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>View Details</Text>
              </Pressable>
            </View>
          ))}
          {nextCursor ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingMore}
              onPress={() => void handleLoadMore()}
              style={styles.loadMoreBtn}
            >
              <Text style={styles.outlineBtnText}>
                {loadingMore ? 'Loading...' : 'Load More Transactions'}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}

      {/* Collapsed Test Payment Instructions */}
      <View style={styles.card}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: instructionsOpen }}
          onPress={() => setInstructionsOpen((prev) => !prev)}
          style={styles.headerRow}
        >
          <Text style={styles.cardTitle}>Test Payment Instructions</Text>
          <Text style={styles.linkText}>
            {instructionsOpen ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
        {instructionsOpen ? (
          <View style={{ gap: 4, marginTop: 4 }}>
            <Text style={styles.meta}>
              Supported Razorpay India Test Cards (UPI QR disabled in Test
              Mode):
            </Text>
            <Text style={styles.meta}>Visa: 4100 2800 0000 1007</Text>
            <Text style={styles.meta}>Mastercard: 5555 5100 0008 1006</Text>
            <Text style={styles.meta}>RuPay: 6527 6589 0000 1005</Text>
            <Text style={styles.sub}>
              Use any future expiry, any 3-digit CVV, and any 4–10 digit test
              OTP (or Netbanking → Success).
            </Text>
          </View>
        ) : null}
      </View>

      {/* Razorpay Test Checkout Modal */}
      <Modal
        visible={Boolean(checkoutOrder)}
        transparent
        animationType="slide"
        onRequestClose={() => void handleDismissCheckout()}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.heading}>Razorpay Test Mode Checkout</Text>
            {checkoutOrder ? (
              <Text style={styles.sub}>
                Order {checkoutOrder.razorpayOrderId} ·{' '}
                {checkoutOrder.driveTitle} ·{' '}
                {formatInr(formatMobilePaymentAmount(checkoutOrder.payment))}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void Linking.openURL(
                  'https://campus-placement-tracker-six.vercel.app/recruiter',
                )
              }
              style={styles.outlineBtn}
            >
              <Text style={styles.outlineBtnText}>
                Open Web Razorpay Checkout
              </Text>
            </Pressable>
            <Text style={styles.sub}>
              Or enter the Razorpay Test Payment ID and Signature returned by
              Checkout to verify on backend:
            </Text>
            <TextInput
              accessibilityLabel="Razorpay Payment ID"
              placeholder="pay_..."
              value={rpPaymentId}
              onChangeText={setRpPaymentId}
              style={styles.input}
            />
            <TextInput
              accessibilityLabel="Razorpay Signature"
              placeholder="HMAC SHA-256 signature"
              value={rpSignature}
              onChangeText={setRpSignature}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                disabled={verifying}
                onPress={() => void handleDismissCheckout()}
                style={styles.outlineBtn}
              >
                <Text style={styles.outlineBtnText}>Cancel Checkout</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={verifying}
                onPress={() => void handleVerifyCheckout()}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>
                  {verifying ? 'Verifying...' : 'Verify Payment'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={Boolean(pendingCancel)}
        title="Cancel Pending Order"
        message={`Cancel pending order ${pendingCancel?.razorpayOrderId ?? ''}? This marks the abandoned checkout as failed so you can retry payment.`}
        confirmLabel="Confirm Cancel"
        cancelLabel="Keep Order"
        busy={Boolean(
          pendingCancel && busyPaymentId === pendingCancel.paymentId,
        )}
        onConfirm={() => void handleConfirmCancelPending()}
        onCancel={() => setPendingCancel(null)}
      />

      <DetailModal
        visible={Boolean(selectedTx)}
        title="Transaction Details"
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
            {selectedTx.failureReason ? (
              <Text style={styles.error}>
                Failure Reason: {selectedTx.failureReason}
              </Text>
            ) : null}
            {selectedTx.refundReason ? (
              <Text style={styles.detailItem}>
                Refund Reason: {selectedTx.refundReason}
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
  headerCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heading: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  sub: { fontSize: 12, color: '#64748B' },
  meta: { fontSize: 11, color: '#475569' },
  error: { fontSize: 12, color: '#DC2626' },
  success: { fontSize: 12, color: '#047857' },
  linkText: { fontSize: 12, fontWeight: '600', color: '#4F46E5' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  initialsBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
  },
  feeText: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  primaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryBtnText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  amberOutlineBtn: {
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#FFFBEB',
  },
  amberOutlineText: { fontSize: 11, fontWeight: '600', color: '#B45309' },
  outlineBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
  },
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
  loadMoreBtn: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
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
