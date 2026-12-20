import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { KaesuBrand } from '@/components/KaesuBrand';
import { colors, fontSize, radius, spacing } from '@/constants/theme';

export function LoadingScreen({
  title,
  description,
  tip,
  variant = 'default',
}: {
  title: string;
  description: string;
  tip: string;
  variant?: 'default' | 'skeleton';
}) {
  // Loads that finish fast never flash a loader; skeleton shapes reserve space.
  const [showContent, setShowContent] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowContent(true);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  if (!showContent) {
    return <View style={styles.screen} />;
  }

  if (variant === 'skeleton') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <KaesuBrand style={styles.brandRow} textStyle={styles.brand} />
          <View style={[styles.skeletonBlock, styles.skeletonHero]} />
          <View style={[styles.skeletonBlock, styles.skeletonCard]} />
          <View style={[styles.skeletonBlock, styles.skeletonCard]} />
          <View style={[styles.skeletonBlock, styles.skeletonCardShort]} />
          <View style={styles.loadingRow}>
            <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} size="small" />
            <Text style={styles.loadingText}>{title}</Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.content}>
        <KaesuBrand style={styles.brandRow} textStyle={styles.brand} />

        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.illustration}
        >
          <View style={styles.orb} />
          <View style={styles.illustrationHeader}>
            <Text style={styles.illustrationEyebrow}>SHARED SPENDING</Text>
            <View style={styles.headerDots}>
              <View style={styles.headerDot} />
              <View style={[styles.headerDot, styles.headerDotSoft]} />
              <View style={[styles.headerDot, styles.headerDotSoft]} />
            </View>
          </View>

          <View style={styles.flowRow}>
            <View style={styles.person}>
              <View style={styles.youAvatar}>
                <Text style={styles.youAvatarText}>Y</Text>
              </View>
              <Text style={styles.personLabel}>You</Text>
            </View>
            <View style={styles.transfer}>
              <View style={styles.transferLine} />
              <View style={styles.rupeeBadge}>
                <Text style={styles.rupeeText}>₹</Text>
              </View>
              <View style={styles.transferLine} />
            </View>
            <View style={styles.person}>
              <View style={styles.groupAvatar}>
                <View style={styles.groupAvatarBack} />
                <View style={styles.groupAvatarFront} />
              </View>
              <Text style={styles.personLabel}>Group</Text>
            </View>
          </View>

          <View style={styles.balanceCard}>
            <View style={styles.balanceCopy}>
              <Text style={styles.balanceEyebrow}>FAIR SHARES</Text>
              <View style={styles.balanceLine} />
              <View style={styles.balanceLineShort} />
            </View>
            <View style={styles.balanceMark}>
              <Text style={styles.balanceMarkText}>↗</Text>
            </View>
          </View>
        </View>

        <View style={styles.message}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
        </View>

        <View style={styles.tipCard}>
          <View style={styles.tipMark}>
            <Text style={styles.tipMarkText}>i</Text>
          </View>
          <View style={styles.tipCopy}>
            <Text style={styles.tipEyebrow}>A KAESU TIP</Text>
            <Text style={styles.tipText}>{tip}</Text>
          </View>
        </View>

        <View style={styles.loadingRow}>
          <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} size="small" />
          <Text style={styles.loadingText}>Getting things ready</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    alignItems: 'center',
    backgroundColor: colors.background,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  content: {
    gap: spacing.lg,
    maxWidth: 420,
    width: '100%',
  },
  brandRow: {
    alignSelf: 'center',
  },
  brand: {
    color: colors.ink,
    fontSize: fontSize.heading,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  illustration: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radius.card + 8,
    borderWidth: 1,
    gap: spacing.md,
    overflow: 'hidden',
    padding: spacing.lg,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
  },
  orb: {
    backgroundColor: colors.surface,
    borderRadius: 80,
    height: 160,
    opacity: 0.72,
    position: 'absolute',
    right: -54,
    top: -70,
    width: 160,
  },
  illustrationHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  illustrationEyebrow: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  headerDots: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  headerDot: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    height: 6,
    width: 6,
  },
  headerDotSoft: {
    backgroundColor: colors.surface,
  },
  flowRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  person: {
    alignItems: 'center',
    gap: spacing.xs,
    width: 56,
  },
  youAvatar: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  youAvatarText: {
    color: colors.owedToYou,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  groupAvatar: {
    height: 42,
    position: 'relative',
    width: 48,
  },
  groupAvatarBack: {
    backgroundColor: colors.avatarOtherBg,
    borderColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 2,
    height: 30,
    left: 0,
    position: 'absolute',
    top: 4,
    width: 30,
  },
  groupAvatarFront: {
    backgroundColor: colors.butter,
    borderColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 2,
    height: 30,
    position: 'absolute',
    right: 0,
    top: 4,
    width: 30,
  },
  personLabel: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  transfer: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    marginHorizontal: spacing.sm,
  },
  transferLine: {
    backgroundColor: colors.border,
    flex: 1,
    height: 2,
  },
  rupeeBadge: {
    alignItems: 'center',
    backgroundColor: colors.butter,
    borderColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 3,
    height: 40,
    justifyContent: 'center',
    marginHorizontal: -1,
    width: 40,
  },
  rupeeText: {
    color: colors.tagInkOnButter,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  balanceCard: {
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radius.card,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  balanceCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  balanceEyebrow: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  balanceLine: {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    height: 7,
    width: '78%',
  },
  balanceLineShort: {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    height: 5,
    width: '46%',
  },
  balanceMark: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  balanceMarkText: {
    color: colors.owedToYou,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  message: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    color: colors.ink,
    fontSize: fontSize.title - 4,
    fontWeight: '700',
    letterSpacing: -0.5,
    lineHeight: fontSize.title,
    textAlign: 'center',
  },
  description: {
    color: colors.inkMuted,
    fontSize: fontSize.body,
    lineHeight: fontSize.body + 7,
    maxWidth: 340,
    textAlign: 'center',
  },
  tipCard: {
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
  },
  tipMark: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  tipMarkText: {
    color: colors.accent,
    fontSize: fontSize.body,
    fontWeight: '700',
  },
  tipCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  tipEyebrow: {
    color: colors.accent,
    fontSize: fontSize.caption,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  tipText: {
    color: colors.ink,
    fontSize: fontSize.caption + 1,
    lineHeight: fontSize.body + 5,
  },
  loadingRow: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
  },
  loadingText: {
    color: colors.inkMuted,
    fontSize: fontSize.caption,
    fontWeight: '600',
  },
  skeletonBlock: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    width: '100%',
  },
  skeletonHero: {
    height: 120,
  },
  skeletonCard: {
    height: 72,
  },
  skeletonCardShort: {
    alignSelf: 'flex-start',
    height: 72,
    width: '62%',
  },
});
