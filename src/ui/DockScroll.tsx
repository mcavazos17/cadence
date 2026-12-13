import React, { createContext, useContext } from 'react';
import { FlatList as NativeList, ScrollView as NativeScroll, StyleSheet,
  type FlatListProps, type ScrollViewProps } from 'react-native';

// Content padding scrolls with the last row. Viewport padding would prevent the
// scroll surface from drawing anything behind the floating dock.
export const DockClearance = createContext(0);
export const useDockClearance = () => useContext(DockClearance);

function useDockPadding(props: ScrollViewProps) {
  const clearance = useDockClearance();
  if (props.horizontal || !clearance) return props.contentContainerStyle;
  const style = StyleSheet.flatten(props.contentContainerStyle);
  const bottom = style?.paddingBottom ?? style?.paddingVertical ?? style?.padding ?? 0;
  return [props.contentContainerStyle, { paddingBottom: clearance + (typeof bottom === 'number' ? bottom : 0) }];
}

export type ScrollView = React.ComponentRef<typeof NativeScroll>;
export function ScrollView(props: ScrollViewProps & { ref?: React.Ref<ScrollView> }) {
  return <NativeScroll {...props} contentContainerStyle={useDockPadding(props)} />;
}

export type FlatList<T> = NativeList<T>;
export function FlatList<T>(props: FlatListProps<T> & { ref?: React.Ref<NativeList<T>> }) {
  return <NativeList {...props} contentContainerStyle={useDockPadding(props)} />;
}
