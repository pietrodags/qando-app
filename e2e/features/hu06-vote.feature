@HU06
Feature: Vote and edit my vote
  As a participant, I want to say which options suit me and which one I prefer,
  and to correct my answer, so that the organizer can find the date that works best.

  Background:
    Given today is "2026-06-15" in "Europe/Madrid"
    And a named event "Cena de verano" with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"

  Scenario: A participant votes
    When I open the participation link and type the name "Luis"
    And I mark "2026-07-06" as available, "2026-07-10" as preferred and "2026-07-11" as unavailable
    And I confirm my vote
    Then I see the thank-you screen with a private "Editar mi voto" link
    And the results of "Cena de verano" show "Luis" available on 6 and 10 July, preferring 10 July

  Scenario: A participant votes on times
    Given a named event "Pádel" with the times "2026-07-06 18:00", "2026-07-06 19:30-21:00" and "2026-07-08 18:00" and the deadline "2026-07-01"
    When I open the participation link and type the name "Luis"
    And I mark the day "2026-07-08" as unavailable and go on to the times
    Then I see only the times of "2026-07-06"
    When I mark "19:30 a 21:00" on "2026-07-06" as preferred
    And I confirm my times and send my vote
    Then the results of "Pádel" show "Luis" available at 18:00 on 6 July, preferring 19:30 to 21:00 and not on 8 July

  Scenario: Options that overlap are answered one by one
    Given a named event "Escapada" with the ranges "2026-07-07..2026-07-10" and "2026-07-08..2026-07-11" and the deadline "2026-07-01"
    When I open the participation link and type the name "Luis"
    And I mark "2026-07-07..2026-07-10" as preferred and "2026-07-08..2026-07-11" as unavailable
    And I confirm my vote
    Then I see the thank-you screen with a private "Editar mi voto" link
    And the results of "Escapada" show "Luis" preferring the first range and not available on the second

  Scenario: Only one option can be preferred
    When I open the participation link and type the name "Luis"
    And I mark "2026-07-06" as preferred
    And I mark "2026-07-10" as preferred
    Then only "2026-07-10" is preferred and "2026-07-06" is available

  Scenario: The same browser reopens the vote to edit it
    Given I have voted as "Luis" with "2026-07-06" available
    When I open the participation link again in the same browser
    Then I see my previous answers
    When I mark "2026-07-06" as unavailable and confirm
    Then the results count 1 voter and "Luis" is unavailable on 6 July

  Scenario: The private link edits the vote from another browser
    Given I have voted as "Luis"
    When I open my "Editar mi voto" link in another browser
    Then I see my previous answers

  Scenario: Nobody votes behind a private link whose vote could not be read
    Given I have voted as "Luis"
    When I open my "Editar mi voto" link in another browser that cannot read my vote
    Then that browser offers only to try again
    When I load that page again
    Then that browser offers only to try again
    When my vote can be read there and I press "Reintentar"
    Then I see my previous answers

  Scenario: A vote deleted on request leaves the event
    Given I have voted as "Luis"
    When my vote is deleted on request with my "Editar mi voto" link
    Then the results count 0 voters
    When I open the participation link again in the same browser
    Then I see no previous vote
    When I open my "Editar mi voto" link in another browser
    Then that browser says "No encontramos ningún voto con este enlace."

  Scenario: The organizer's own vote in an anonymous event is deleted on request
    Given an anonymous event "Cena anónima" with 2 votes
    And the organizer has voted on "Cena anónima"
    When the vote of "ana@example.com", its organizer, is deleted on request with the participation link
    Then the results count 2 voters
    When I open the management page of "Cena anónima"
    Then the management page offers "Votar"

  Scenario: A name needs at least two characters
    When I open the participation link and type the name "A"
    Then the voting choices are disabled
    When I type the name "Li"
    Then the voting choices are enabled

  Scenario: An anonymous event never asks for or stores a name
    Given an anonymous event "Cena anónima" with the date "2026-07-06"
    When I vote on it
    Then I was not asked for a name
    And the API stores no name for my vote

  Scenario: Somebody on the event's list votes with a link of their own
    Given only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    When I open the link of "Ana"
    Then I vote as "Ana", whose name I cannot change
    When I mark "2026-07-06" as available, "2026-07-10" as preferred and "2026-07-11" as unavailable
    And I confirm my vote
    Then I see the thank-you screen, which sends me to my own link to change my vote
    And the results of "Cena de verano" show "Ana" available on 6 and 10 July, preferring 10 July

  Scenario: Their own link opens the vote again in another browser
    Given only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    And I have voted with the link of "Ana" and "2026-07-06" available
    When I open the link of "Ana" in another browser
    Then that browser says "Ya has votado."
    And I vote as "Ana", whose name I cannot change
    When I go on to choose my preferences
    Then I see my previous answers
    When I mark "2026-07-06" as unavailable and confirm
    Then the results count 1 voter and "Ana" is unavailable on 6 July

  Scenario: The page goes on with the same person after it is loaded again
    Given only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    When I open the link of "Ana"
    Then I vote as "Ana", whose name I cannot change
    When I load that page again
    Then I vote as "Ana", whose name I cannot change

  Scenario: With a list of who votes, the participation link votes for nobody
    Given only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    When I open the participation link
    Then I see "Para votar, abre tu enlace." and no options to vote

  Scenario: A link of nobody on the list votes for nobody
    Given only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    When I open the link of "Ana" copied in part
    Then I see "Este enlace no sirve para votar." and no options to vote

  Scenario: The organizer chooses who votes while the page is open
    When I open the participation link and type the name "Luis"
    And only "Ana", "Hugo" and "Luis" can vote, each with a link of their own
    And I press "Me adapto a lo que elija la mayoría…"
    Then I see "Tu voto no se ha enviado." and no options to vote
    And the vote is not stored

  Scenario: A participant votes with an email confirmed by a code
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    When I open the participation link and type the name "Eva" and the email "eva@example.com"
    And I press "Quiero elegir mis preferencias…"
    Then I am asked for the voting code emailed to "eva@example.com"
    When I type the code emailed to "eva@example.com"
    And I mark "2026-07-06" as available, "2026-07-10" as preferred and "2026-07-11" as unavailable
    And I confirm my vote
    Then I see the thank-you screen without a private link
    And the results of "Cena con email" show "Eva" available on 6 and 10 July, preferring 10 July

  Scenario: "Me adapto…" is sent once the code is right
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    When I open the participation link and type the name "Eva" and the email "eva@example.com"
    And I press "Me adapto a lo que elija la mayoría…"
    Then the results count 0 voters
    When I type the code emailed to "eva@example.com"
    Then I see the thank-you screen without a private link
    And the results count 1 voter

  Scenario: The page still asks for the code after it is loaded again
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    When I open the participation link and type the name "Eva" and the email "eva@example.com"
    And I press "Me adapto a lo que elija la mayoría…"
    Then I am asked for the voting code emailed to "eva@example.com"
    When I reload the page
    Then I am asked for the voting code emailed to "eva@example.com"
    When I type the code emailed to "eva@example.com"
    Then I see the thank-you screen without a private link
    And the results count 1 voter

  Scenario: The same email from another browser opens the vote it has
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I have voted as "Eva" with the email "eva@example.com" and "2026-07-06" available
    When I open the participation link in another browser with the name "Eva María" and the email "eva@example.com"
    And I press "Me adapto a lo que elija la mayoría…" there and type the code emailed to "eva@example.com"
    Then I see "Ya has votado con este email." with the name "Eva"
    And my vote is still the one I sent
    When I go on to choose my preferences
    Then I see my previous answers
    When I mark "2026-07-06" as unavailable and confirm
    Then the results count 1 voter and "Eva" is unavailable on 6 July

  Scenario: Another way of writing the same email opens the vote it has
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I have voted as "Eva" with the email "eva@example.com" and "2026-07-06" available
    When I open the participation link in another browser with the name "Luis" and the email "eva+luis@example.com"
    And I press "Me adapto a lo que elija la mayoría…" there and type the code emailed to "eva+luis@example.com"
    Then I see "Ya has votado con este email." with the name "Eva"
    And my vote is still the one I sent

  Scenario: The same browser reopens the vote of its email, or votes with another
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I have voted as "Eva" with the email "eva@example.com" and "2026-07-06" available
    When I open the participation link again in the same browser
    Then I see "Ya has votado." with the name "Eva"
    And I am not asked for an email
    When I press "Votar con otro email" and type the name "Luis" and the email "luis@example.com"
    And I press "Me adapto a lo que elija la mayoría…"
    And I type the code emailed to "luis@example.com"
    Then I see the thank-you screen without a private link
    And the results count 2 voters

  Scenario: Whoever is signed in votes with the email of the account and no code
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    Then the name "Ana" and the email "ana@example.com" are already there
    When I press "Me adapto a lo que elija la mayoría…"
    Then I see the thank-you screen without a private link
    And the results count 1 voter

  Scenario: "¿No eres tú?" ends the session, and somebody else votes
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    And I press "Cerrar sesión" under the email I would vote with
    Then I see "Has cerrado sesión."
    And I am asked for a name and an email to vote
    And the header shows that nobody is signed in
    When I type the name "Marcos" and the email "marcos@example.com"
    And I press "Me adapto a lo que elija la mayoría…"
    And I type the code emailed to "marcos@example.com"
    Then I see the thank-you screen without a private link
    And the results count 1 voter
    When I open the participation link
    Then I see "Ya has votado." with the name "Marcos"
    And the header shows that nobody is signed in

  Scenario: Signed out from the account menu on the calendar, somebody else votes with the days marked
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I am signed in as "marcos@example.com" with the name "Marcos"
    When I open the participation link
    And I press "Quiero elegir mis preferencias…"
    And I mark "2026-07-10" as preferred and "2026-07-11" as unavailable
    And I sign out from the account menu
    Then I am on step 1
    And I am asked for a name and an email to vote
    And the cursor is in the name to vote with
    And the header shows that nobody is signed in
    When I type the name "Ana" and the email "ana@example.com"
    And I press "Quiero elegir mis preferencias…"
    And I type the code emailed to "ana@example.com"
    Then I am on step 2
    And "2026-07-10" is still preferred and "2026-07-11" unavailable
    When I confirm my vote
    Then the results of "Cena con email" show "Ana" available on 6 and 10 July, preferring 10 July

  Scenario: Signed out from the account menu, a named event keeps the step and the days marked
    Given I am signed in as "marcos@example.com" with the name "Marcos"
    When I open the participation link and type the name "Ana"
    And I press "Quiero elegir mis preferencias…"
    And I mark "2026-07-10" as preferred and "2026-07-11" as unavailable
    And I sign out from the account menu
    Then I am on step 2
    And "2026-07-10" is still preferred and "2026-07-11" unavailable
    And the header shows that nobody is signed in
    When I confirm my vote
    Then the results of "Cena de verano" show "Ana" available on 6 and 10 July, preferring 10 July

  Scenario: Signed out from the account menu once the vote is sent, I am on the home page
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I am signed in as "marcos@example.com" with the name "Marcos"
    And I have voted signed in with "2026-07-06" available
    When I choose "Cerrar sesión" in the header menu
    Then I see "Has cerrado sesión." on the home page

  Scenario: The vote sent signed in shows while the session lasts, in any browser
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I am signed in as "ana@example.com" with the name "Ana"
    And I have voted signed in with "2026-07-06" available
    When I open the participation link
    Then I see "Ya has votado con este email." with the name "Ana"
    And I see "¿No eres tú? Cerrar sesión"
    When I sign in as "ana@example.com" in another browser and open the participation link there
    Then I see "Ya has votado con este email." with the name "Ana"
    When I sign out from the account menu of the first browser
    And I open the participation link
    Then I am asked for a name and an email to vote
    And the results count 1 voter

  Scenario: An email confirmed with no vote sent shows nothing of the vote its account sends
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    When I open the participation link and type the name "Ana" and the email "ana@example.com"
    And I press "Quiero elegir mis preferencias…"
    And I type the code emailed to "ana@example.com"
    And I am signed in as "ana@example.com" with the name "Ana"
    And I have voted signed in with "2026-07-06" available
    And I sign out from the account menu
    And I open the participation link
    Then I am asked for a name and an email to vote

  Scenario: A vote sent with a code and changed signed in goes with the session too
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I have voted as "Ana" with the email "ana@example.com" and "2026-07-06" available
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    Then I see "Ya has votado con este email." with the name "Ana"
    When I press "Me adapto a lo que elija la mayoría…"
    Then I see the thank-you screen without a private link
    And the results count 1 voter
    When I sign out from the account menu
    And I open the participation link
    Then I am asked for a name and an email to vote

  Scenario: Whoever signs in where somebody else has voted sees their own vote
    Given an event "Cena con email" that asks for the email, with the dates "2026-07-06", "2026-07-10" and "2026-07-11" and the deadline "2026-07-01"
    And I have voted as "Marcos" with the email "marcos@example.com" and "2026-07-06" available
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    Then the name "Ana" and the email "ana@example.com" are already there
    When I press "Me adapto a lo que elija la mayoría…"
    Then I see the thank-you screen without a private link
    And the results count 2 voters
    When I sign out from the account menu
    And I open the participation link
    Then I see "Ya has votado." with the name "Marcos"

  Scenario: The organizer votes from the participation link while signed in, and signed out somebody else does
    Given I am signed in as "ana@example.com" with the name "Ana"
    And I own the event "Excursión"
    When I open the participation link
    Then I see the days at once, every one available
    When I confirm my vote
    Then I see the organizer's thank-you screen, which shares the participation link
    When I sign out from the account menu
    Then I am on step 1
    And the voting choices are disabled
    When I type the name "Luis"
    And I press "Me adapto a lo que elija la mayoría…"
    Then I see the thank-you screen with a private "Editar mi voto" link
    And the results count 2 voters

  Scenario: The vote the organizer had cast with their name is theirs once signed in, and somebody else votes after them
    Given "ana@example.com" owns the event "Excursión"
    And I have voted as "Ana" with "2026-07-06" available
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    And I confirm my vote
    Then the results count 1 voter
    When I sign out from the account menu
    And I type the name "Luis"
    And I press "Me adapto a lo que elija la mayoría…"
    Then I see the thank-you screen with a private "Editar mi voto" link
    And the results count 2 voters

  Scenario: The vote the organizer had sent with a code goes with the session, also when they only look at it
    Given "ana@example.com" owns the event "Excursión" that asks for the email
    And I have voted as "Ana" with the email "ana@example.com" and "2026-07-06" available
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    Then I see my own vote's days
    When I sign out from the account menu
    Then I am asked for a name and an email to vote
    When I open the participation link
    Then I am asked for a name and an email to vote

  Scenario: A vote the organizer had sent with a code is theirs once signed in, and goes with the session
    Given "ana@example.com" owns the event "Excursión" that asks for the email
    And I have voted as "Ana" with the email "ana@example.com" and "2026-07-06" available
    And I am signed in as "ana@example.com" with the name "Ana"
    When I open the participation link
    And I confirm my vote
    Then I see the organizer's thank-you screen, which shares the participation link
    And the results count 1 voter
    When I sign out from the account menu
    Then I am asked for a name and an email to vote

  Scenario: Submitting twice stores one vote
    When I confirm my vote twice in a row
    Then the results count 1 voter

  Scenario: Two tabs of the same browser store one vote
    When I confirm my vote in two tabs of the same browser at once
    Then the results count 1 voter

  Scenario: Voting is closed after the deadline
    Given today is "2026-07-02" in "Europe/Madrid"
    When I open the participation link
    Then I see "Votación cerrada" and no options to vote

  Scenario: Voting closed shows that my vote was registered
    Given I have voted as "Luis"
    And today is "2026-07-02" in "Europe/Madrid"
    When I open the participation link again in the same browser
    Then I see "Votación cerrada" and "Tu voto quedó registrado."

  Scenario: A vote sent after the deadline from an open page is refused
    Given I have opened the participation link on "2026-07-01" at 23:58
    When I confirm my vote at 00:01 on "2026-07-02"
    Then the vote is not stored
    And I see "Votación cerrada" and "Tu voto no ha llegado a tiempo:"

  Scenario: A confirmed event shows the date without counts
    Given the organizer has confirmed "2026-07-10"
    When I open the participation link
    Then I see "Fecha confirmada" and "viernes 10 de julio de 2026" without any counts
    And I cannot vote

  Scenario: A cancelled event says so under its title
    Given "Cena de verano" has been cancelled
    When I open the participation link
    Then I see "Evento cancelado" and "Cena de verano"
    And I cannot vote

  Scenario: A link of no event shows the page not found
    When I open a participation link of an event that does not exist
    Then I see the heading "Página no encontrada"
    And I am not offered to try again

  Scenario Outline: The API rejects invalid votes
    When the API receives a vote with <problem>
    Then it answers 400 and nothing is stored

    Examples:
      | problem                              |
      | an option of the event missing       |
      | an unknown state                     |
      | two preferred options                |

  Scenario: The API answers a vote for an option the event does not have as changed options
    When the API receives a vote with an option from another event
    Then it answers 409 and nothing is stored
