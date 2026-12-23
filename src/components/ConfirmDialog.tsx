import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';

/**
 * Shared confirmation dialog for destructive or hard-to-undo actions.
 * Cancel is the safe default: backdrop taps and the Android back button
 * both cancel. Confirm turns red in destructive mode. Async actions pass
 * confirmBusy (and optionally busyLabel) to lock both buttons while the
 * caller works.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  confirmBusy = false,
  busyLabel,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string | null;
  destructive?: boolean;
  confirmBusy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onCancel} transparent visible={visible}>
      <View style={styles.root}>
        <Pressable
          accessibilityLabel={cancelLabel === null ? 'Dismiss dialog' : 'Cancel confirmation'}
          accessibilityRole="button"
          disabled={confirmBusy}
          onPress={onCancel}
          style={styles.backdrop}
        />
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.actions}>
            {cancelLabel !== null ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={cancelLabel}
                disabled={confirmBusy}
                onPress={onCancel}
                style={({ pressed }) => [
                  styles.button,
                  styles.cancelButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.cancelButtonText}>{cancelLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              disabled={confirmBusy}
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.button,
                destructive ? styles.dangerButton : styles.confirmButton,
                pressed && styles.pressed,
                confirmBusy && styles.busyButton,
              ]}
            >
              <Text style={styles.confirmButtonText}>
                {confirmBusy ? (busyLabel ?? confirmLabel) : confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  backdrop: {
    backgroundColor: 'rgba(33, 48, 28, 0.4)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    gap: spacing.md,
    padding: spacing.lg,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '700',
  },
  message: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    lineHeight: 21,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  button: {
    alignItems: 'center',
    borderRadius: radius.card,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  cancelButton: {
    backgroundColor: colors.surface,
  },
  cancelButtonText: {
    color: colors.ink,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  confirmButton: {
    backgroundColor: colors.accent,
  },
  dangerButton: {
    backgroundColor: colors.danger,
  },
  confirmButtonText: {
    color: colors.card,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
  busyButton: {
    opacity: 0.6,
  },
});
