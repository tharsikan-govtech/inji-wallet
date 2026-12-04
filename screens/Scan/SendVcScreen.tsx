import React, {useContext, useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Button, Column, Text} from '../../components/ui';
import {Theme} from '../../components/ui/styleUtils';
import {useSendVcScreen} from './SendVcScreenController';
import {VerifyIdentityOverlay} from '../VerifyIdentityOverlay';
import {BackHandler} from 'react-native';
import {useInterpret} from '@xstate/react';
import {GlobalContext} from '../../shared/GlobalContext';
import {useFocusEffect} from '@react-navigation/native';
import {VcItemContainer} from '../../components/VC/VcItemContainer';
import {createVCItemMachine} from '../../machines/VerifiableCredential/VCItemMachine/VCItemMachine';
import {
  getImpressionEventData,
  sendImpressionEvent,
} from '../../shared/telemetry/TelemetryUtils';
import {TelemetryConstants} from '../../shared/telemetry/TelemetryConstants';
import {
  getVCsOrderedByPinStatus,
  VCItemContainerFlowType,
} from '../../shared/Utils';
import {FaceVerificationAlertOverlay} from './FaceVerificationAlertOverlay';
import {LIVENESS_CHECK} from '../../shared/constants';
import {VCMetadata} from '../../shared/VCMetadata';
import {
  filterByIds,
  matchBleRequest,
  parseBleDcqlQuery,
} from '../../shared/openIdBLE/bleRequest';

/**
 * BLE share: when the verifier's connection QR carries a DCQL query (ERL verifier app), only the cards that match it are listed,
 * using the same matcher as online VP sharing. Without a query, or where matching isn't available, every card is listed.
 */
export const SendVcScreen: React.FC = () => {
  const {t} = useTranslation('SendVcScreen');
  const controller = useSendVcScreen();
  const dcqlQuery = useMemo(
    () => parseBleDcqlQuery(controller.openId4VpUri),
    [controller.openId4VpUri],
  );
  // undefined: still matching; null: no filter
  const [matchingIds, setMatchingIds] = useState<
    Set<string> | null | undefined
  >(dcqlQuery ? undefined : null);

  useEffect(() => {
    if (!dcqlQuery) {
      setMatchingIds(null);
      return;
    }
    let live = true;
    setMatchingIds(undefined);
    matchBleRequest(dcqlQuery, controller.shareableVcs).then(ids => {
      if (live) setMatchingIds(ids);
    });
    return () => {
      live = false;
    };
  }, [dcqlQuery]);

  if (matchingIds === undefined) {
    return (
      <Column fill align="center" crossAlign="center" padding="24">
        <Text color={Theme.Colors.textValue}>{t('checkingRequest')}</Text>
      </Column>
    );
  }

  const vcsMetadata = filterByIds(controller.shareableVcsMetadata, matchingIds);
  if (matchingIds != null && vcsMetadata.length === 0) {
    return (
      <Column
        fill
        align="center"
        padding="24"
        backgroundColor={Theme.Colors.lightGreyBackgroundColor}>
        <Text weight="bold" align="center" color={Theme.Colors.textValue}>
          {t('noMatchingCards')}
        </Text>
        <Text align="center" margin="12 0 24 0" color={Theme.Colors.textLabel}>
          {t('noMatchingCardsHint')}
        </Text>
        <Button
          type="gradient"
          title={t('reject')}
          loading={controller.isCancelling}
          onPress={controller.CANCEL}
        />
      </Column>
    );
  }

  return (
    <SendVcList
      controller={controller}
      vcsMetadata={vcsMetadata}
      filtered={matchingIds != null}
    />
  );
};

const SendVcList: React.FC<{
  controller: ReturnType<typeof useSendVcScreen>;
  vcsMetadata: VCMetadata[];
  filtered: boolean;
}> = ({controller, vcsMetadata, filtered}) => {
  const {t} = useTranslation('SendVcScreen');
  const {appService} = useContext(GlobalContext);
  const shareableVcsMetadataOrderedByPinStatus =
    getVCsOrderedByPinStatus(vcsMetadata);
  let service;
  if (shareableVcsMetadataOrderedByPinStatus?.length > 0) {
    const vcMetadata = shareableVcsMetadataOrderedByPinStatus[0];
    const firstVCMachine = useRef(
      createVCItemMachine(
        appService.getSnapshot().context.serviceRefs,
        vcMetadata,
      ),
    );

    service = useInterpret(firstVCMachine.current);
  }

  useEffect(() => {
    if (service) {
      controller.SELECT_VC_ITEM(0)(service);
    }
  }, []);
  useEffect(() => {
    sendImpressionEvent(
      getImpressionEventData(
        TelemetryConstants.FlowType.senderVcShare,
        TelemetryConstants.Screens.vcList,
      ),
    );
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => true;

      const disableBackHandler = BackHandler.addEventListener(
        'hardwareBackPress',
        onBackPress,
      );

      return () => disableBackHandler.remove();
    }, []),
  );

  return (
    <React.Fragment>
      <Column fill backgroundColor={Theme.Colors.lightGreyBackgroundColor}>
        <Column>
          <Text
            margin="15 0 13 24"
            weight="bold"
            color={Theme.Colors.textValue}
            style={{position: 'relative'}}>
            {filtered ? t('pleaseSelectRequested') : t('pleaseSelectAnId')}
          </Text>
        </Column>
        <Column scroll>
          {shareableVcsMetadataOrderedByPinStatus.map((vcMetadata, index) => (
            <VcItemContainer
              key={vcMetadata.getVcKey()}
              vcMetadata={vcMetadata}
              margin="0 2 8 2"
              onPress={controller.SELECT_VC_ITEM(index)}
              selectable
              selected={index === controller.selectedIndex}
              flow={VCItemContainerFlowType.VC_SHARE}
              isPinned={vcMetadata.isPinned}
            />
          ))}
        </Column>
        <Column
          style={Theme.SendVcScreenStyles.shareOptionButtonsContainer}
          backgroundColor={Theme.Colors.whiteBackgroundColor}>
          {controller.verifiableCredentialData[0].face && (
            <Button
              type="gradient"
              title={t('acceptRequestAndVerify')}
              styles={{marginTop: 12}}
              disabled={controller.selectedIndex == null}
              onPress={controller.VERIFY_AND_ACCEPT_REQUEST}
            />
          )}

          <Button
            type="gradient"
            styles={{marginTop: 12}}
            title={t('acceptRequest')}
            disabled={controller.selectedIndex == null}
            onPress={controller.ACCEPT_REQUEST}
          />

          <Button
            type="clear"
            loading={controller.isCancelling}
            title={t('reject')}
            onPress={controller.CANCEL}
          />
        </Column>
      </Column>

      <VerifyIdentityOverlay
        credential={controller.credential}
        verifiableCredentialData={controller.verifiableCredentialData}
        isVerifyingIdentity={controller.isVerifyingIdentity}
        onCancel={controller.CANCEL}
        onFaceValid={controller.FACE_VALID}
        onFaceInvalid={controller.FACE_INVALID}
        isInvalidIdentity={controller.isInvalidIdentity}
        onNavigateHome={controller.GO_TO_HOME}
        onRetryVerification={controller.RETRY_VERIFICATION}
        isLivenessEnabled={LIVENESS_CHECK}
      />

      <FaceVerificationAlertOverlay
        isVisible={controller.isFaceVerificationConsent}
        onConfirm={controller.FACE_VERIFICATION_CONSENT}
        close={controller.DISMISS}
      />
    </React.Fragment>
  );
};
