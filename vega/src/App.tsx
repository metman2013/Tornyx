// Tornyx for Fire TV with Vega OS: a full-screen web view of the Tornyx TV
// screen. It opens the TV launcher on tornyx.org, which asks once for your
// Tornyx server's address and then shows <server>/tv.html: the same screen
// as the Fire OS / Android TV app. Nothing about your station is kept here.
//
// Build it with Amazon's Vega SDK (see README.md in this folder).

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from '@amazon-devices/webview';

const START = 'https://tornyx.org/tv/?app=vega';

export const App = () => (
  <View style={styles.root}>
    <WebView
      source={{ uri: START }}
      javaScriptEnabled
      domStorageEnabled // remembers the server address and the panel choice
      allowSystemKeyEvents // Back reaches the page (closes its menu); Home leaves the app
      mixedContentMode="always" // a server on the home network is plain http://
      mediaPlaybackRequiresUserAction={false}
    />
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#081326' },
});
