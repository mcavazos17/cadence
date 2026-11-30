import { AppRegistry, Platform } from 'react-native';

if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask('CadenceCar', () => require('./src/car/driver').carTask);
}
require('expo-router/entry');
