@HU01
Feature: Sign in with Google
  As an organizer with a Google account, I want to sign in with it in one or two taps,
  so that I need not leave the page to fetch a code from my email.

  Background:
    Given today is "2026-06-15" in "Europe/Madrid"
    And emails are delivered to a test mailbox

  Scenario: Continuing with Google on the last step keeps the wizard and needs no code
    Given my Google account is "ana@gmail.com", with the name "Ana"
    And I have reached the last step of the creation wizard without giving my name
    When I press "Continuar con Google"
    Then the last step shows my email "ana@gmail.com" as text, not as a field
    And the last step shows the name "Ana" over the email "ana@gmail.com", and asks for no name
    When I press "Crear"
    Then I see the "¡Hecho!" step without being asked for a code
    And the event is owned by the account "ana@gmail.com"

  Scenario: The same email is the same account, with Google or with a code
    Given my Google account is "ana@gmail.com", with the name "Ana"
    And the account "ana@gmail.com" owns the events "Cena de verano" and "Excursión"
    When I open "Mis eventos" without a session
    Then I am asked to sign in
    When I press "Continuar con Google"
    Then I see "Mis eventos" listing "Cena de verano" and "Excursión"

  Scenario: Connecting an assistant with Google goes on to the consent page
    Given my Google account is "ana@gmail.com", with the name "Ana"
    When "Claude" asks to connect to qando
    Then I am on the sign-in page
    When I press "Continuar con Google"
    Then the consent page names "Claude" and says it will see, create and manage my events
    When I press "Permitir"
    Then "Claude" is connected to the account of "ana@gmail.com"

  Scenario: Two accounts of one person are joined once her email changes at Google
    Given my Google account is "ana.garcia@company.test", with the name "Ana", of a company
    And I have signed in with Google
    And "ana.garcia@company.test" owns the event "Cena de verano"
    And "ana.lopez@company.test" owns the event "Excursión"
    And I have signed out
    When my company changes my email to "ana.lopez@company.test"
    And I open "Mis eventos" without a session
    And I press "Continuar con Google"
    Then I see "Mis eventos" listing "Cena de verano" and "Excursión"
    And no account or event exists for "ana.garcia@company.test"

  Scenario: A sign-in with Google that fails says so and loses nothing
    Given my Google account is "ana@gmail.com", with the name "Ana"
    And I have reached the last step of the creation wizard
    And the sign-in with Google will fail
    When I press "Continuar con Google"
    Then I am told under the button "No hemos podido entrar con Google. Inténtalo de nuevo o usa tu email."
    And the wizard still holds everything I entered

  Scenario: An email Google does not answer for signs in with a code
    Given my Google account is "ana@example.com", with the name "Ana"
    When I open "Mis eventos" without a session
    And I press "Continuar con Google"
    Then I am told under the button "Google no puede confirmar que este email sea tuyo. Escríbelo abajo y te enviamos un código."
    When I sign in with "ana@example.com" and the emailed code
    Then I see "Mis eventos"

  Scenario: Giving up at Google comes back with nothing said
    Given I have reached the last step of the creation wizard
    And I will give up at Google
    When I press "Continuar con Google"
    Then nothing is said under the button
    And the wizard still holds everything I entered

  Scenario: The browser inside another app is not offered Google, which refuses it
    Given I browse inside Instagram
    When I open "Mis eventos" without a session
    Then I am asked to sign in
    And I am not offered to continue with Google
