import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {Pressable, View} from 'react-native';
import {ActorRefFrom} from 'xstate';
import {ErrorMessageOverlay, MessageOverlay} from '../../MessageOverlay';
import {Theme} from '../../ui/styleUtils';
import {VCMetadata} from '../../../shared/VCMetadata';
import {format} from 'date-fns';
import testIDProps from '../../../shared/commonUtil';

import {VCCardSkeleton} from '../common/VCCardSkeleton';
import {VCCardViewContent} from './VCCardViewContent';
import {useVcItemController} from '../VCItemController';
import {getCredentialIssuersWellKnownConfig} from '../../../shared/openId4VCI/Utils';
import {CARD_VIEW_DEFAULT_FIELDS, isVCLoaded} from '../common/VCUtils';
import {VCItemMachine} from '../../../machines/VerifiableCredential/VCItemMachine/VCItemMachine';
import {useTranslation} from 'react-i18next';
import {Copilot} from '../../ui/Copilot';
import {VCProcessor} from '../common/VCProcessor';
import {CheckboxSelectionType} from '../../ui/checkbox/Checkbox';

// The issuer metadata the card is drawn with. When the issuer no longer lists the
// card's configuration, the card is shown with the default fields (as when the
// metadata cannot be fetched) instead of staying a loading card.
export function cardWellknown(response: any): any {
  return response?.matchingCredentialIssuerMetadata ?? {fallback: 'true'};
}

export const VCCardView: React.FC<VCItemProps> = ({
  vcMetadata,
  selectable,
  selected,
  selectionType = CheckboxSelectionType.SINGLE,
  disableSelection = false,
  onPress,
  isDownloading,
  isPinned,
  flow,
  isInitialLaunch = false,
  isTopCard = false,
  minimalDisclosure = false,
  onDisclosuresChange,
  sdClaimsPath,
  onMeasured,
  testId,
}) => {
  const controller = useVcItemController(vcMetadata);
  const {t} = useTranslation();
  const cardRef = useRef<View>(null);

  const service = controller.VCItemService;
  const verifiableCredentialData = controller.verifiableCredentialData;
  const generatedOn = -controller.generatedOn;

  const formattedDate =
    generatedOn && format(new Date(generatedOn), 'MM/dd/yyyy');

  useEffect(() => {
    controller.UPDATE_VC_METADATA(vcMetadata);
  }, [vcMetadata]);

  const [fields, setFields] = useState([]);
  const [wellknown, setWellknown] = useState(null);
  const [vc, setVc] = useState(null);

  useEffect(() => {
    if (onMeasured && cardRef.current) {
      const handle = requestAnimationFrame(() => {
        cardRef.current?.measureInWindow((x, y, width, height) => {
          if (width > 0 && height > 0) {
            onMeasured({x, y, width, height});
          }
        });
      });

      return () => cancelAnimationFrame(handle);
    }
  }, [onMeasured]);

  useEffect(() => {
    async function loadVc() {
      if (!isDownloading) {
        const processedData = await VCProcessor.processForRendering(
          controller.credential,
          controller.verifiableCredentialData.format,
        );
        setVc(processedData);
      }
    }
    loadVc();
  }, [isDownloading, controller.credential]);

  useEffect(() => {
    if (!verifiableCredentialData || !verifiableCredentialData.vcMetadata)
      return;
    const {
      credentialConfigurationId,
      vcMetadata: {format},
    } = verifiableCredentialData;
    // ERL: wait until the card's data is loaded. Before that the configuration id is undefined, the lookup fails, and if
    // that failed lookup resolves after the real one its fallback ("Identity Card") overwrote the card's name.
    if (!credentialConfigurationId && !isVCLoaded(controller.credential)) {
      return;
    }
    let stale = false;

    if (vcMetadata.issuerHost) {
      getCredentialIssuersWellKnownConfig(
        vcMetadata.issuerHost,
        CARD_VIEW_DEFAULT_FIELDS,
        credentialConfigurationId,
        format,
        vcMetadata.issuerHost,
      )
        .then(response => {
          if (stale) return;
          setWellknown(cardWellknown(response));
          controller.STORE_INCOMING_VC_WELLKNOWN_CONFIG(
            verifiableCredentialData?.vcMetadata.issuerHost,
            response.wellknownResponse,
          );
          setFields(response.fields);
        })
        .catch(error => {
          if (stale) return;
          setWellknown({fallback: 'true'});
          console.error(
            'Error occurred while fetching wellknown for viewing VC ',
            error,
          );
        });
    }
    return () => {
      stale = true;
    };
  }, [verifiableCredentialData]);

  if (!isVCLoaded(controller.credential) || !wellknown || !vc) {
    return <VCCardSkeleton />;
  }

  const CardViewContent = () => (
    <VCCardViewContent
      vcMetadata={vcMetadata}
      walletBindingResponse={controller.walletBindingResponse}
      credential={vc}
      verifiableCredentialData={verifiableCredentialData}
      wellknown={wellknown}
      selectable={selectable}
      disableSelection={disableSelection}
      selected={selected}
      selectionType={selectionType}
      service={service}
      isPinned={isPinned}
      onPress={handleVcSelection}
      flow={flow}
      isKebabPopUp={controller.isKebabPopUp}
      DISMISS={controller.DISMISS}
      KEBAB_POPUP={controller.KEBAB_POPUP}
      isInitialLaunch={isInitialLaunch}
      onDisclosuresChange={onDisclosuresChange}
      claimsPath={sdClaimsPath}
      minimalDisclosure={minimalDisclosure}
    />
  );

  const wrapTopCard = () => (
    <Copilot
      description={t('copilot:cardMessage')}
      order={6}
      title={t('copilot:cardTitle')}>
      {CardViewContent()}
    </Copilot>
  );

  const handleVcSelection = () => {
    if (!disableSelection) onPress(service);
  };

  return (
    <>
      <MessageOverlay
        progress={true}
        title={t('In Progress')}
        isVisible={controller.isReverifyingVc}
      />

      <Pressable
        ref={cardRef}
        accessible={false}
        {...(testId ? testIDProps(testId) : {})}
        onPress={handleVcSelection}
        style={
          selected
            ? Theme.Styles.selectedBindedVc
            : Theme.Styles.closeCardBgContainer
        }>
        {(isInitialLaunch || controller.isTourGuide) && isTopCard
          ? wrapTopCard()
          : CardViewContent()}
      </Pressable>
      <ErrorMessageOverlay
        isVisible={controller.isSavingFailedInIdle}
        error={controller.storeErrorTranslationPath}
        onDismiss={controller.DISMISS}
        translationPath={'VcDetails'}
      />
    </>
  );
};

export interface VCItemProps {
  vcMetadata: VCMetadata;
  margin?: string;
  selectable?: boolean;
  selected?: boolean;
  selectionType?: CheckboxSelectionType;
  onPress: (vcRef?: ActorRefFrom<typeof VCItemMachine>) => void;
  onShow?: (vcRef?: ActorRefFrom<typeof VCItemMachine>) => void;
  isDownloading?: boolean;
  isPinned?: boolean;
  flow?: string;
  isInitialLaunch?: boolean;
  isTopCard?: boolean;
  sdClaimsPath?: Set<string>;
  minimalDisclosure?: boolean;
  onDisclosuresChange?: (paths: string[]) => void;
  testId?: string;
  disableSelection?: boolean;
  onMeasured?: (rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
}
