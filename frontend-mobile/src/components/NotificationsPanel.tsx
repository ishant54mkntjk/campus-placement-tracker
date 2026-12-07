import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MobileApiError } from '@/services/auth-api';
import {
  fetchMobileNotifications,
  markAllMobileNotificationsRead,
  markMobileNotificationRead,
  type MobileNotificationItem,
} from '@/services/notifications-api';
import { loadMobileSessionTokens } from '@/services/secure-session';
import { parseMobileEnv } from '@/utils/env';

export function NotificationsPanel() {
  const [items, setItems] = useState<MobileNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchMobileNotifications()
        .then((res) => {
          if (cancelled) return;
          setItems(res?.items ?? []);
          setUnreadCount(res?.unreadCount ?? 0);
          setErrorMsg(null);
        })
        .catch((err) => {
          if (!cancelled) {
            setErrorMsg(
              err instanceof MobileApiError
                ? err.message
                : 'Unable to load notifications',
            );
          }
        });
    };

    load();

    const env = parseMobileEnv();
    if (!env.EXPO_PUBLIC_WS_URL || typeof WebSocket === 'undefined') {
      return () => {
        cancelled = true;
      };
    }

    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const connect = async () => {
      if (cancelled) return;
      const tokens = await loadMobileSessionTokens();
      if (!tokens?.accessToken || cancelled) return;
      const sep = env.EXPO_PUBLIC_WS_URL!.includes('?') ? '&' : '?';
      socket = new WebSocket(
        `${env.EXPO_PUBLIC_WS_URL}${sep}token=${encodeURIComponent(tokens.accessToken)}`,
      );
      socket.onopen = () => {
        attempts = 0;
        load();
      };
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as { type?: string };
          if (data.type === 'NOTIFICATION_CREATED') {
            load();
          }
        } catch {
          // Ignore malformed hint frames.
        }
      };
      socket.onclose = () => {
        if (cancelled) return;
        attempts += 1;
        const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(attempts, 5));
        reconnectTimer = setTimeout(() => {
          void connect();
        }, delayMs);
      };
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  const handleMarkRead = async (item: MobileNotificationItem) => {
    try {
      const res = await markMobileNotificationRead(
        item.notificationId,
        item.createdAt,
      );
      setItems((prev) =>
        prev.map((n) =>
          n.notificationId === item.notificationId ? res.notification : n,
        ),
      );
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Mark read failed',
      );
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await markAllMobileNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setErrorMsg(
        err instanceof MobileApiError ? err.message : 'Mark all read failed',
      );
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Notifications (Unread: {unreadCount})</Text>
        {unreadCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleMarkAllRead()}
          >
            <Text style={styles.link}>Mark All Read</Text>
          </Pressable>
        ) : null}
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {items.length === 0 ? (
        <Text style={styles.muted}>No notifications yet.</Text>
      ) : (
        items.map((item) => (
          <View key={item.notificationId} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={styles.muted}>{item.message}</Text>
            </View>
            {!item.isRead ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleMarkRead(item)}
                style={styles.btn}
              >
                <Text style={styles.btnText}>Read</Text>
              </Pressable>
            ) : null}
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  link: { fontSize: 12, fontWeight: '600', color: '#4F46E5' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemTitle: { fontSize: 14, fontWeight: '600', color: '#0F172A' },
  muted: { fontSize: 12, color: '#64748B' },
  error: { fontSize: 12, color: '#DC2626' },
  btn: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  btnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
});
