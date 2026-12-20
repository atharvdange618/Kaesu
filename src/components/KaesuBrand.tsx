import {
  Image,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { colors, fontSize, radius, spacing } from '@/constants/theme';

export function KaesuBrand({
  style,
  textStyle,
}: {
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  return (
    <View style={[styles.container, style]}>
      <Image
        accessible={false}
        importantForAccessibility="no"
        source={require<ImageSourcePropType>('../../assets/images/icon.png')}
        style={styles.mark}
      />
      <Text importantForAccessibility="yes" style={[styles.wordmark, textStyle]}>
        Kaesu
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  mark: {
    borderRadius: radius.chip,
    height: 28,
    width: 28,
  },
  wordmark: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
});
