import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return (parts[0]?.[0] ?? '?').toUpperCase();
  }
  const first = parts[0]?.[0] ?? '';
  const last = parts[parts.length - 1]?.[0] ?? '';
  return `${first}${last}`.toUpperCase();
}

export function Avatar({
  name,
  size = 32,
  tint = 'other',
}: {
  name: string;
  size?: number;
  tint?: 'me' | 'other';
}) {
  const isMe = tint === 'me';
  return (
    <View
      accessibilityLabel={name}
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: isMe ? colors.surface : colors.avatarOtherBg,
        },
      ]}
    >
      <Text
        style={[
          styles.initials,
          {
            color: isMe ? colors.owedToYou : colors.avatarOtherInk,
            fontSize: Math.round(size * 0.36),
          },
        ]}
      >
        {initialsOf(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    flexShrink: 0,
    justifyContent: 'center',
  },
  initials: {
    fontWeight: '700',
  },
});
