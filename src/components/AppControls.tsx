import React from "react";
import { Pressable, Text, View } from "react-native";
import { APP_THEME, appStyles } from "../styles/appStyles";

/** Render a labeled action button with accessible press behavior. */
export function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  danger = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  danger?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        appStyles.button,
        secondary && appStyles.secondary,
        danger && { backgroundColor: "#512C32" },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text
        style={[
          appStyles.buttonText,
          (secondary || danger) && { color: APP_THEME.text },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
/** Render a compact status tag. */
export function Tag({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return <Text style={appStyles.tag}>{children}</Text>;
}
/** Render a numeric flight metric and its caption. */
export function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}): React.JSX.Element {
  return (
    <View style={appStyles.metric}>
      <Text style={appStyles.metricValue}>{value}</Text>
      <Text style={appStyles.caption}>{label}</Text>
    </View>
  );
}
