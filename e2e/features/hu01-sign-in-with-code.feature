@HU01
Feature: Sign in with an email code
  As an organizer, I want my account to be created when I verify my email with a code,
  without a password, and to sign in and out from any device,
  so that I manage all my events in one place without a sign-up form.

  Background:
    Given today is "2026-06-15" in "Europe/Madrid"
    And emails are delivered to a test mailbox

  Scenario: The first event of a browser creates the account
    Given I have filled the creation wizard with the email "ana@example.com"
    When I press "Crear"
    Then I am asked for the code emailed to "ana@example.com"
    When I type the code emailed to "ana@example.com"
    Then I am told that the code is right and only my name is missing
    And the cursor is in the name field
    When I type my name "Ana"
    And I press "Crear evento"
    Then I see the "¡Hecho!" step with the participation link
    And the header shows that I am signed in as "Ana"
    And the event is owned by the account "ana@example.com"

  Scenario: A signed-in organizer creates an event without a code
    Given I am signed in as "ana@example.com"
    When I reach the last step of the creation wizard
    Then the last step shows my email "ana@example.com" as text, not as a field
    And I see "¿No eres tú? Cerrar sesión"
    When I press "Crear"
    Then I see the "¡Hecho!" step without being asked for a code

  Scenario: "¿No eres tú?" signs out and keeps the wizard
    Given I am signed in as "ana@example.com"
    And I have reached the last step of the creation wizard
    When I press "Cerrar sesión" under my email
    Then I see "Has cerrado sesión."
    And the last step asks for my email
    And the wizard still holds everything I entered

  Scenario: Signed out from the account menu, the dates of the wizard stay on screen
    Given I am signed in as "ana@example.com"
    And I have reached the last step of the creation wizard
    When I go back to step 2
    And I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión."
    And I am on step 2
    When I go on to the last step
    Then the wizard still holds everything I entered

  Scenario: Signed out from the account menu with nothing written in the wizard, I am on the home page
    Given I am signed in as "ana@example.com"
    When I open the home page
    Then I am on step 1
    When I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión." on the home page

  Scenario: An expired session asks for a code at "Crear"
    Given I am signed in as "ana@example.com"
    And I have reached the last step of the creation wizard
    And my session has expired an hour after signing in
    When I press "Crear"
    Then I see "Tu sesión ha caducado."
    And I am asked for the code emailed to "ana@example.com"
    When I type the code emailed to "ana@example.com"
    Then I see the "¡Hecho!" step with the participation link
    And the event is owned by the account "ana@example.com"

  Scenario: Signing in on another device shows all my events
    Given the account "ana@example.com" owns the events "Cena de verano" and "Excursión"
    And I am on the home page of a new browser
    When I press "Entrar" and sign in with "ana@example.com" and the emailed code
    Then I see "Mis eventos" listing "Cena de verano" and "Excursión"

  Scenario: A signed-in organizer's home page is the wizard
    Given I am signed in as "ana@example.com"
    When I open the home page
    Then I am on step 1

  Scenario: A private page asks to sign in and then continues to it
    When I open "Mis eventos" without a session
    Then I am asked to sign in
    When I sign in with "ana@example.com" and the emailed code
    Then I see "Mis eventos"

  Scenario: Signing out deletes the session and the stored management links
    Given I am signed in as "ana@example.com"
    And I have opened the management page of my event "Cena de verano"
    When I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión." on the home page
    And the API refuses my old session
    And this browser no longer opens the management page of "Cena de verano" without its link

  Scenario: Signing out while the event is being created leaves no way into it
    Given I am signed in as "ana@example.com"
    And I have reached the last step of the creation wizard
    When I press "Crear", and the event is stored but its answer held back
    And I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión." on the home page
    When the answer held back arrives
    Then this browser keeps no way into the event
    And I own exactly one event

  Scenario: An event answered before its tab hears of the sign-out leaves no way into it
    Given this tab hears nothing from the others
    And I am signed in as "ana@example.com"
    And I have reached the last step of the creation wizard
    When I press "Crear", and the event is stored but its answer held back
    And I sign out in another tab, where "bea@example.com" then signs in
    And the answer held back arrives
    Then this browser keeps no management link of the event created

  Scenario: The email typed in the wizard goes with a sign-out from the account menu
    Given the account "ana@example.com" has the name "Ana"
    And I have filled the creation wizard with the email "ana@example.com"
    And the answer to the next "Crear" will be lost once the event is stored
    When I press "Crear"
    And I type the code emailed to "ana@example.com"
    Then I see an error with "Reintentar"
    When I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión."
    And the last step asks for my email
    And the wizard still holds everything I entered

  Scenario: The email typed in the wizard goes with a sign-out whose answer was lost
    Given the account "ana@example.com" has the name "Ana"
    And I have filled the creation wizard with the email "ana@example.com"
    And the answer to the next "Crear" will be lost once the event is stored
    When I press "Crear"
    And I type the code emailed to "ana@example.com"
    Then I see an error with "Reintentar"
    Given the answer to the next sign-out will be lost once the session has ended
    When I choose "Cerrar sesión" in the header menu
    Then I see "No se ha podido cerrar sesión. Inténtalo de nuevo."
    When I open the creation wizard
    Then the email field is empty
    And the wizard still holds everything I entered

  Scenario: The email typed in the wizard goes with a sign-out while its tab was away
    Given I have filled the creation wizard with the email "ana@example.com"
    And I have left qando in this tab
    And I have signed in as "ana@example.com" and signed out in another tab
    When I open the creation wizard
    Then the email field is empty
    And the wizard still holds everything I entered

  Scenario: A wrong code tells how many attempts are left
    Given I have been sent a code at "ana@example.com"
    When I type a wrong code
    Then I see "Código incorrecto. Te quedan 4 intentos."
    When 30 seconds have passed
    And I type a wrong code 4 more times
    Then I see "Demasiados intentos." and "Enviar código nuevo"
    And the right code is no longer accepted

  @system-clock
  Scenario: An expired code asks for a new one
    Given I have been sent a code at "ana@example.com"
    And 11 minutes have passed
    When I type the code from the email
    Then I see "El código ha caducado." and "Enviar código nuevo"

  Scenario: The code can be resent after a countdown, and only the newest one works
    Given I have been sent a code at "ana@example.com"
    Then "Reenviar código" is disabled with a countdown
    When 30 seconds have passed and I press "Reenviar código"
    Then a second code is emailed to "ana@example.com"
    And the first code is no longer accepted

  Scenario: An email is sent at most 5 codes an hour
    Given I have been sent a code at "ana@example.com"
    When I press "Reenviar código" every 30 seconds until 5 codes have been emailed
    And 30 seconds have passed and I press "Reenviar código"
    Then I am told "Has pedido demasiados códigos." and "Podrás pedir otro en 58 min."
    And only 5 codes have been emailed to "ana@example.com"

  Scenario: A mistyped email can be changed without losing the wizard
    Given I have filled the creation wizard with the email "ana@exmaple.com"
    And I have pressed "Crear"
    When I press "Cambiar email"
    Then the email field still holds "ana@exmaple.com"
    And the wizard still holds everything I entered
    And no account or event exists for "ana@exmaple.com"

  Scenario: The wizard survives a reload while waiting for the code
    Given I have filled the creation wizard with the email "ana@example.com"
    And I have pressed "Crear"
    When I reload the page
    Then I am asked for the code emailed to "ana@example.com"
    When I press "Cambiar email"
    Then the wizard still holds everything I entered

  Scenario: The API refuses to manage an event without a credential or with another account's session
    Given an event "Cena de verano" owned by "ana@example.com" with no votes
    When the API is asked for the management data of "Cena de verano" without a session or its link
    Then it answers 401
    When "bea@example.com", signed in, asks the API for the management data of "Cena de verano"
    Then it answers 403

  Scenario: The API refuses "Mis eventos" without a session
    When the API is asked for "Mis eventos" without a session
    Then it answers 401

  Scenario: Deleting my account with a code deletes it and all my events
    Given the account "ana@example.com" owns the events "Cena de verano" and "Excursión"
    And the account "ana@example.com" cancelled the event "Partido de pádel"
    And I am signed in as "ana@example.com"
    When I choose "Eliminar mi cuenta" beside my email in the header menu
    And I press "Enviar código"
    And I type the code emailed to "ana@example.com"
    Then I see "Se han eliminado tu cuenta y tus eventos." on the home page
    And the header offers "Entrar"
    And the voting links of "Cena de verano", "Excursión" and "Partido de pádel" show "Página no encontrada"
    And no account exists for "ana@example.com"

  Scenario: A wrong code deletes nothing
    Given the account "ana@example.com" owns the events "Cena de verano" and "Excursión"
    And I am signed in as "ana@example.com"
    When I choose "Eliminar mi cuenta" beside my email in the header menu
    And I press "Enviar código"
    And I type a wrong code
    Then I see "Código incorrecto. Te quedan 4 intentos."
    And the account "ana@example.com" still owns "Cena de verano" and "Excursión"
