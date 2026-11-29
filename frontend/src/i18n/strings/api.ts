import { defineStrings, getLang } from '..';

export const apiStrings = defineStrings({
  en: {
    searchStartFailed: 'Could not start the search',
    aiHelpFailed: 'AI help failed',
    settingsSaved: 'Settings saved to your profile!',
    rateLimited: 'Too many attempts. Try again in a few minutes.',
    checkPassed: 'Check passed.',
    waitlistLoadFailed: 'Could not load the waiting list',
    approveFailed: 'Could not approve the request',
    rejectFailed: 'Could not reject the request',
  },
  bg: {
    searchStartFailed: 'Неуспешно стартиране на търсенето',
    aiHelpFailed: 'Помощта от AI не успя',
    settingsSaved: 'Настройките са запазени успешно в профила ви!',
    rateLimited: 'Твърде много опити. Опитайте отново след няколко минути.',
    checkPassed: 'Проверката премина успешно.',
    waitlistLoadFailed: 'Неуспешно извличане на списъка с чакащи',
    approveFailed: 'Неуспешно одобряване на заявката',
    rejectFailed: 'Неуспешно отказване на заявката',
  },
});

export const apiText = (key: keyof typeof apiStrings.en) => apiStrings[getLang()][key];
