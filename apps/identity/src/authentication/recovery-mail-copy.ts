/** Approved account email copy, shared by the HTML and plain-text alternatives. */
export const mailCopy = {
  ru: {
    security: "Безопасность",
    expiry: "Код действует 10 минут",
    secret: "Никому не сообщайте код.",
    ignore: "Если вы его не запрашивали, просто удалите письмо.",
    unexpected: "Это были не вы?",
    enroll: {
      subject: "Подтвердите почту для восстановления",
      snippet: "Введите код в настройках Shape of You. Он действует 10 минут.",
      title: "Подтвердите почту",
      lead: "Введите код в настройках Shape of You, чтобы подтвердить адрес для восстановления доступа."
    },
    recover: {
      subject: "Код для восстановления доступа",
      snippet: "Вам также понадобится код из приложения или резервный код.",
      title: "Восстановление доступа",
      lead: "Введите код в Shape of You. Затем укажите код из приложения-аутентификатора или резервный код."
    },
    changed: {
      subject: "Изменились настройки восстановления",
      snippet: "Проверьте способы восстановления доступа в разделе «Безопасность».",
      title: "Настройки изменились",
      lead: "В вашем аккаунте Shape of You обновлены настройки восстановления доступа.",
      action: "Проверьте способы восстановления",
      detail: "В Shape of You откройте «Настройки» → «Безопасность» → «Восстановление доступа».",
      advice: "Сразу завершите незнакомые сеансы и удалите чужие ключи в разделе «Безопасность»."
    },
    replaced: {
      subject: "После восстановления создан новый ключ доступа",
      snippet: "Прежние ключи больше не работают. Настройте восстановление заново.",
      title: "Создан новый ключ доступа",
      lead: "Доступ к Shape of You восстановлен. Прежние ключи больше не работают. Все старые сеансы завершены.",
      action: "Настройте восстановление заново",
      detail: "Войдите с новым ключом. Подключите приложение-аутентификатор или создайте новые резервные коды.",
      advice: "Сразу смените пароль от почты и завершите незнакомые сеансы в почтовом сервисе."
    }
  },
  en: {
    security: "Security",
    expiry: "Code expires in 10 minutes",
    secret: "Never share this code.",
    ignore: "If you didn’t request it, you can delete this email.",
    unexpected: "Didn’t make this change?",
    enroll: {
      subject: "Confirm your recovery email",
      snippet: "Enter the code in Shape of You settings within 10 minutes.",
      title: "Confirm your email",
      lead: "Enter this code in your Shape of You settings to use this email address for account recovery."
    },
    recover: {
      subject: "Your account recovery code",
      snippet: "You’ll also need an authenticator code or a backup code.",
      title: "Recover your account",
      lead: "Enter this code on the Shape of You recovery screen. You’ll also need a code from your authenticator app or a backup code."
    },
    changed: {
      subject: "Your recovery settings have changed",
      snippet: "Review your account recovery options under Security.",
      title: "Recovery settings changed",
      lead: "The recovery options for your Shape of You account have been updated.",
      action: "Check your recovery options",
      detail: "In Shape of You, open Settings → Security → Account recovery.",
      advice: "Go to Security right away. End unfamiliar sessions and remove any passkeys you don’t recognize."
    },
    replaced: {
      subject: "A new passkey was created after account recovery",
      snippet: "Your previous passkeys no longer work. Set up recovery again.",
      title: "New passkey created",
      lead: "Your Shape of You account was recovered. Your old passkeys no longer work and all previous sessions have ended.",
      action: "Set up recovery again",
      detail: "Sign in with your new passkey. Connect an authenticator app or generate new backup codes.",
      advice: "Change your email password immediately and sign out of any unfamiliar sessions with your email provider."
    }
  }
} as const;
